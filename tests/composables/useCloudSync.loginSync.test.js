import { ElMessageBox } from "element-plus";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

/**
 * 回归测试：登录同步的两个问题
 *   1. 「本地有、云端没有」提示不准 —— 空族谱不该被提示，且要逐棵标注人数
 *   2. 从提示里点「上传到云端」后，左上角同步状态要刷新
 */

const msg = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock("element-plus", () => ({
  ElMessage: msg,
  ElMessageBox: { confirm: vi.fn() },
}));

const svc = vi.hoisted(() => ({
  fetchCloudTrees: vi.fn(),
  getCloudCounts: vi.fn(),
  getCloudUpdatedAt: vi.fn(),
  getLocalCloudTs: vi.fn(),
  pullTree: vi.fn(),
  pushTree: vi.fn(),
  setLocalCloudTs: vi.fn(),
  updateTreeMeta: vi.fn(),
  SyncConflictError: class SyncConflictError extends Error {
    constructor() {
      super("conflict");
    }
  },
  TreePayloadInvalidError: class TreePayloadInvalidError extends Error {
    constructor(summary) {
      super(summary);
      this.summary = summary;
    }
  },
}));

vi.mock("../../src/services/syncService.js", () => svc);
vi.mock("../../src/services/historyService.js", () => ({
  backupBeforeOverwrite: vi.fn(() => ({ backedUp: false, members: 0, relationships: 0 })),
  isHistoryPaused: vi.fn(() => false),
  localDataSummary: vi.fn((treeId) => {
    const raw = localStorage.getItem(`zu_pu_tree_${treeId}`);
    if (!raw) return { members: 0, relationships: 0 };
    const fd = JSON.parse(raw);
    return {
      members: Array.isArray(fd?.members) ? fd.members.length : 0,
      relationships: Array.isArray(fd?.relationships) ? fd.relationships.length : 0,
    };
  }),
  pushSnapshot: vi.fn(),
}));

import { useCloudSync } from "../../src/composables/useCloudSync.js";
import { useAuthStore } from "../../src/stores/authStore.js";
import { useTreeListStore } from "../../src/stores/treeListStore.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

installLocalStorageMock();

const OWNER = "11111111-1111-1111-1111-111111111111";

function seedTree(id, members = []) {
  localStorage.setItem(
    `zu_pu_tree_${id}`,
    JSON.stringify({ members, relationships: [], titleAliases: {} }),
  );
}

/** 登录态已就位时构造 useCloudSync：immediate watch 会立刻跑一遍登录同步 */
function setup({ loggedIn = true } = {}) {
  setActivePinia(createPinia());
  const auth = useAuthStore();
  const list = useTreeListStore();
  if (loggedIn) auth.user = { id: OWNER, email: "o@t.com" };
  const sync = useCloudSync();
  return { auth, list, sync };
}

/** 登录同步是长串 await，需要多轮微任务 + 宏任务才能跑完 */
async function drain() {
  for (let i = 0; i < 40; i++) {
    await nextTick();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
  }
}

const TWO_MEMBERS = [{ id: 1, name: "甲" }, { id: 2, name: "乙" }];

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  svc.pushTree.mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  svc.getCloudCounts.mockResolvedValue({ members: 0, relationships: 0 });
  svc.getCloudUpdatedAt.mockResolvedValue(null);
  svc.getLocalCloudTs.mockReturnValue(null);
  svc.fetchCloudTrees.mockResolvedValue([]);
});

describe("登录同步 · 本地独有族谱提示", () => {
  it("空族谱不进提示，有数据的族谱提示并标注人数", async () => {
    const { list } = setup({ loggedIn: false });

    const withData = list.createTree("有人的家谱");
    seedTree(withData, TWO_MEMBERS);

    const emptyId = list.createTree("默认家谱");
    seedTree(emptyId, []);

    ElMessageBox.confirm.mockResolvedValue("confirm");
    // watch 依赖 isLoggedIn，置为 true 后触发登录同步
    const auth = useAuthStore();
    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1);
    const [message, title] = ElMessageBox.confirm.mock.calls[0];
    expect(title).toBe("上传本地族谱");
    expect(message).toContain("有人的家谱");
    expect(message).toContain("2 人");
    expect(message).not.toContain("默认家谱");

    // 只上传有数据那棵
    expect(svc.pushTree).toHaveBeenCalledTimes(1);
    expect(svc.pushTree.mock.calls[0][0]).toBe(withData);
  });

  it("全部是空族谱时不弹提示", async () => {
    const { list } = setup({ loggedIn: false });
    const emptyId = list.createTree("默认家谱");
    seedTree(emptyId, []);

    const auth = useAuthStore();
    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    expect(ElMessageBox.confirm).not.toHaveBeenCalled();
    expect(svc.pushTree).not.toHaveBeenCalled();
  });
});

describe("登录同步 · 上传后左上角同步状态", () => {
  it("点「上传到云端」成功后状态变为 success 并写入本地时间戳", async () => {
    const { auth, list } = setup({ loggedIn: false });
    const id = list.createTree("有人的家谱");
    seedTree(id, TWO_MEMBERS);

    ElMessageBox.confirm.mockResolvedValue("confirm");
    auth.user = { id: OWNER, email: "o@t.com" };
    expect(auth.syncStatus).toBe("idle");

    await drain();

    expect(svc.pushTree).toHaveBeenCalledTimes(1);
    // 关键回归点：这条路径不过 syncToCloud，状态必须由 pushGuarded 刷新
    expect(auth.syncStatus).toBe("success");
    expect(svc.setLocalCloudTs).toHaveBeenCalledWith(id, "2026-01-01T00:00:00.000Z");
  });

  it("上传失败时状态变为 error", async () => {
    const { auth, list } = setup({ loggedIn: false });
    const id = list.createTree("有人的家谱");
    seedTree(id, TWO_MEMBERS);

    svc.pushTree.mockRejectedValue(new Error("网络断了"));
    ElMessageBox.confirm.mockResolvedValue("confirm");
    auth.user = { id: OWNER, email: "o@t.com" };

    await drain();

    expect(auth.syncStatus).toBe("error");
    expect(auth.syncError).toBe("网络断了");
  });
});
