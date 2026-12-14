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
import { parseImportFile, applyImport } from "../../src/services/treeDataExportService.js";
import { useTreeListStore } from "../../src/stores/treeListStore.js";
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
});
