import { ElMessage, ElMessageBox } from "element-plus";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 「不再自动创建空族谱」的回归测试。
 *
 * 背景：`Home.onMounted` 曾经在 `trees.length === 0` 时无条件建一棵「默认家谱」，
 * 导致协作者离开/被移除后进 /app 凭空多出一棵空 owner 树（自测报告 P1）。
 * 现在改为：空列表就是空状态，一律由用户显式点击「新建族谱」。
 */

vi.mock("element-plus", () => ({
  ElMessage: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  ElMessageBox: {
    prompt: vi.fn(),
    confirm: vi.fn(),
  },
}));

vi.mock("../../src/services/treeDataExportService.js", () => ({
  parseImportFile: vi.fn(),
  applyImport: vi.fn(),
}));

import { useTreeActions } from "../../src/composables/useTreeActions.js";
import { isLocalCloudDirty } from "../../src/services/cloudDirty.js";
import { addAcceptedSubmissions, getAcceptedSubmissions } from "../../src/services/localReviewDecisions.js";
import { parseImportFile, applyImport } from "../../src/services/treeDataExportService.js";
import { useChangeReviewStore } from "../../src/stores/changeReviewStore.js";
import { useTreeListStore } from "../../src/stores/treeListStore.js";
import { useTreeStore } from "../../src/stores/treeStore.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

installLocalStorageMock();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setActivePinia(createPinia());
});

describe("useTreeActions · 新建族谱", () => {
  it("用户确认后建树并激活", async () => {
    const list = useTreeListStore();
    const { promptCreateTree } = useTreeActions();

    ElMessageBox.prompt.mockResolvedValue({ value: "我的家谱" });

    const id = await promptCreateTree();

    expect(id).toBeTruthy();
    expect(list.trees).toHaveLength(1);
    expect(list.trees[0].name).toBe("我的家谱");
    expect(list.activeTreeId).toBe(id);
  });

  it("用户取消时不建树", async () => {
    const list = useTreeListStore();
    const { promptCreateTree } = useTreeActions();

    ElMessageBox.prompt.mockRejectedValue("cancel");

    const id = await promptCreateTree();

    expect(id).toBeNull();
    expect(list.trees).toHaveLength(0);
    expect(list.activeTreeId).toBeNull();
  });

  it("多次新建会串行递增默认名，不会覆盖前一棵", async () => {
    const list = useTreeListStore();
    const { promptCreateTree } = useTreeActions();

    ElMessageBox.prompt.mockResolvedValueOnce({ value: "第一棵" });
    ElMessageBox.prompt.mockResolvedValueOnce({ value: "第二棵" });

    await promptCreateTree();
    await promptCreateTree();

    expect(list.trees.map((t) => t.name)).toEqual(["第一棵", "第二棵"]);
  });
});

describe("useTreeActions · 导入族谱", () => {
  const mkFile = (text = "{}") => ({ text: async () => text });

  it("导入成功后激活第一棵并返回 id 列表", async () => {
    const list = useTreeListStore();
    const { importFromFile } = useTreeActions();

    parseImportFile.mockReturnValue({ toImport: [{ name: "导入谱" }], conflicts: [] });
    // 真实 applyImport 会 createTree，这里忠实模拟，否则 switchTree 找不到该 id
    applyImport.mockImplementation((tree) => {
      const id = list.createTree(tree.name);
      return { id, name: tree.name };
    });

    const ids = await importFromFile(mkFile());

    expect(ids).toHaveLength(1);
    expect(list.activeTreeId).toBe(ids[0]);
    expect(list.trees[0].name).toBe("导入谱");
    expect(ElMessage.success).toHaveBeenCalled();
  });

  it("文件格式错误时提示且不抛异常", async () => {
    const { importFromFile } = useTreeActions();

    parseImportFile.mockImplementation(() => {
      throw new Error("无效的族谱数据文件");
    });

    const ids = await importFromFile(mkFile());

    expect(ids).toBeNull();
    expect(ElMessage.error).toHaveBeenCalledWith(
      expect.stringContaining("无效的族谱数据文件"),
    );
  });

  it("全部跳过时不切树，也不提示成功", async () => {
    const list = useTreeListStore();
    const { importFromFile } = useTreeActions();

    parseImportFile.mockReturnValue({ toImport: [], conflicts: [{ name: "重复谱" }] });
    // 冲突时用户关闭弹窗 = 跳过
    ElMessageBox.confirm.mockRejectedValue("close");

    const ids = await importFromFile(mkFile());

    expect(ids).toBeNull();
    expect(list.activeTreeId).toBeNull();
    expect(ElMessage.success).not.toHaveBeenCalled();
  });

  /**
   * 回归（不变量保护）：覆盖导入是整树替换本地内容。
   * 本机「已接受、待同步」的内容会被冲掉 → 两份清单必须一起作废，
   * 并标脏让登录同步补推（覆盖不会经过编辑 watcher）。
   * 若覆盖的正是画布上的树，内存必须重载，否则下一次落盘会把导入数据冲回旧版本。
   */
  it("覆盖导入：清空本机清单、标脏，画布上是该树时重载", async () => {
    const list = useTreeListStore();
    const treeStore = useTreeStore();
    const { importFromFile } = useTreeActions();

    const id = list.createTree("旧谱", { ownerUserId: "11111111-1111-1111-1111-111111111111" });
    list.switchTree(id);
    treeStore.loadTree(id);
    addAcceptedSubmissions(id, ["sub-a"]);
    expect(getAcceptedSubmissions(id)).toEqual(["sub-a"]);
    const store = useChangeReviewStore();
    const seqBefore = store.localDecisionsSeq;

    parseImportFile.mockReturnValue({ toImport: [], conflicts: [{ id, name: "旧谱" }] });
    ElMessageBox.confirm.mockResolvedValue("confirm");
    applyImport.mockImplementation((tree) => {
      // 真实实现在这里整树覆盖 localStorage；用同 id 的树内容模拟
      localStorage.setItem(
        `zu_pu_tree_${tree.id}`,
        JSON.stringify({ members: [{ id: 7, name: "导入的人" }], relationships: [], titleAliases: {} }),
      );
      return { id: tree.id, name: tree.name };
    });

    await importFromFile(mkFile());

    expect(applyImport).toHaveBeenCalledWith(expect.objectContaining({ id }), expect.anything(), "overwrite", expect.anything());
    expect(getAcceptedSubmissions(id)).toEqual([]);
    expect(isLocalCloudDirty(id)).toBe(true);
    // 内存里已是导入后的内容，而不是覆盖前的旧内容
    expect(treeStore.members.map((m) => m.name)).toEqual(["导入的人"]);
    // 清单被清空必须广播：状态条是另一个 useChangeReview 实例，
    // 不通知就会一直显示「N 条已合并，待同步」
    expect(store.localDecisionsSeq).toBeGreaterThan(seqBefore);
  });
});

