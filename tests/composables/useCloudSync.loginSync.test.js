import { ElMessageBox } from "element-plus";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  setLocalCloudHash: vi.fn(),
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

afterEach(async () => {
  // 登录同步是长串 await：若用例结束时还有未跑完的链路，
  // 它会在下一个用例里继续操作共享的 localStorage / mock，造成随机失败。
  await drain();
  // useCloudSync 里有 500ms 的防抖保存定时器，用例结束时它可能还没触发。
  // 若不在下一个用例开始前把它消耗掉，它会在新用例里读新的 store 状态并
  // 调用新的 mock（表现为「别的用例的树被 push」）。真等 600ms 成本可接受。
  await new Promise((r) => setTimeout(r, 600));
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  svc.pushTree.mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  svc.getCloudCounts.mockResolvedValue({ members: 0, relationships: 0 });
  svc.getCloudUpdatedAt.mockResolvedValue(null);
  svc.getLocalCloudTs.mockReturnValue(null);
  svc.fetchCloudTrees.mockResolvedValue([]);
});

describe("登录同步 · 草稿族谱（未登录创建）的归属询问", () => {
  it("有数据的草稿会询问，并列出每棵的人数", async () => {
    const { list } = setup({ loggedIn: false });

    const withData = list.createTree("有人的家谱");
    seedTree(withData, TWO_MEMBERS);
    const emptyId = list.createTree("空草稿");
    seedTree(emptyId, []);

    ElMessageBox.confirm.mockResolvedValue("confirm");
    // watch 依赖 isLoggedIn，置为 true 后触发登录同步
    const auth = useAuthStore();
    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    expect(ElMessageBox.confirm).toHaveBeenCalledTimes(1);
    const [message, title] = ElMessageBox.confirm.mock.calls[0];
    expect(title).toBe("处理本地族谱");
    expect(message).toContain("有人的家谱");
    expect(message).toContain("2 人");
    // 空草稿也一并列出（它会一起被处置，不该悄悄留下）
    expect(message).toContain("空草稿");
  });

  it("选择「加入当前账号」后上传，并把归属写成本账号", async () => {
    const { auth, list } = setup({ loggedIn: false });
    const id = list.createTree("有人的家谱");
    seedTree(id, TWO_MEMBERS);

    ElMessageBox.confirm.mockResolvedValue("confirm");
    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    expect(svc.pushTree).toHaveBeenCalledTimes(1);
    expect(svc.pushTree.mock.calls[0][0]).toBe(id);
    expect(list.trees.find((t) => t.id === id).ownerUserId).toBe(OWNER);
  });

  it("选择「从本机删除」后清掉草稿，且不上传", async () => {
    const { auth, list } = setup({ loggedIn: false });
    const id = list.createTree("有人的家谱");
    seedTree(id, TWO_MEMBERS);

    // cancel = 用户点了「从本机删除」
    ElMessageBox.confirm.mockRejectedValue("cancel");
    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    expect(svc.pushTree).not.toHaveBeenCalled();
    expect(list.trees.some((t) => t.id === id)).toBe(false);
    expect(localStorage.getItem(`zu_pu_tree_${id}`)).toBeNull();
  });
});

describe("登录同步 · 按归属分流，不靠「云端有没有」猜", () => {
  it("已是本账号但云端没有的树：静默补传，不再询问", async () => {
    const { auth, list } = setup({ loggedIn: false });
    // 模拟「上次退出时上传失败」的树
    const id = list.createTree("我的家谱", { ownerUserId: OWNER });
    seedTree(id, TWO_MEMBERS);

    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    expect(ElMessageBox.confirm).not.toHaveBeenCalled();
    expect(svc.pushTree).toHaveBeenCalledTimes(1);
    expect(svc.pushTree.mock.calls[0][0]).toBe(id);
  });

  it("属于其他账号的树：从本机清除，不上传也不询问", async () => {
    const { auth, list } = setup({ loggedIn: false });
    const id = list.createTree("别人的家谱", { ownerUserId: "other-user" });
    seedTree(id, TWO_MEMBERS);

    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    expect(ElMessageBox.confirm).not.toHaveBeenCalled();
    expect(svc.pushTree).not.toHaveBeenCalled();
    expect(list.trees.some((t) => t.id === id)).toBe(false);
    expect(localStorage.getItem(`zu_pu_tree_${id}`)).toBeNull();
  });

  it("归属其他账号的树禁止被 push（防止串账号）", async () => {
    const { auth, list, sync } = setup({ loggedIn: true });
    const id = list.createTree("别人的家谱", { ownerUserId: "other-user" });
    seedTree(id, TWO_MEMBERS);
    auth.user = { id: OWNER, email: "o@t.com" };

    await sync.handleManualSync();
    await drain();

    // 这条是实测踩到的坑：刷新时数据变化触发的防抖同步会抢在登录同步之前跑，
    // 若只拦草稿不拦「归属他人」，就会把别人的树用 INSERT 分支推成自己的。
    // 断言精确到本树的 id：别的用例遗留的 500ms 防抖定时器可能在此刻推它自己的树。
    const pushedIds = svc.pushTree.mock.calls.map((c) => c[0]);
    expect(pushedIds).not.toContain(id);
  });

  it("草稿树禁止被 push 到云端（防止第一次编辑就静默上传）", async () => {
    const { auth, list, sync } = setup({ loggedIn: true });
    const id = list.createTree("草稿家谱");
    seedTree(id, TWO_MEMBERS);
    auth.user = { id: OWNER, email: "o@t.com" };

    // 直接调用手动同步，草稿不应产生任何 push
    await sync.handleManualSync();
    await drain();

    const pushedIds = svc.pushTree.mock.calls.map((c) => c[0]);
    expect(pushedIds).not.toContain(id);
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

describe("被移除的协作树 · 本地清理", () => {
  it("协作树被移除后从列表清除，且不会凭空新建默认族谱", async () => {
    const { auth, list } = setup({ loggedIn: false });

    // 本地只有一棵协作树（自测报告 P1 的复现条件）
    const collabId = list.createTree("别人家的谱");
    list.setTreeRole(collabId, "editor");
    seedTree(collabId, TWO_MEMBERS);
    list.switchTree(collabId);

    // 云端已没有这棵树（owner 移除了我）
    svc.fetchCloudTrees.mockResolvedValue([]);

    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    // 协作树被清掉
    expect(list.trees.some((t) => t.id === collabId)).toBe(false);
    // 关键：不得凭空造出一棵「默认家谱」
    expect(list.trees).toHaveLength(0);
    expect(list.activeTreeId).toBeNull();
  });

  it("协作者的树被移除时，它的本地数据键要一并清掉", async () => {
    const { auth, list } = setup({ loggedIn: false });

    const collabId = list.createTree("别人家的谱");
    list.setTreeRole(collabId, "editor");
    seedTree(collabId, TWO_MEMBERS);
    localStorage.setItem(`zu_pu_cloud_ts_${collabId}`, "2026-01-01T00:00:00.000Z");
    localStorage.setItem(`zu_pu_history_${collabId}`, JSON.stringify([{ x: 1 }]));
    localStorage.setItem(
      `zu_pu_submitted_base_${collabId}`,
      JSON.stringify({ cloudUpdatedAt: "2026-01-01T00:00:00.000Z", members: [] }),
    );

    svc.fetchCloudTrees.mockResolvedValue([]);

    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    expect(localStorage.getItem(`zu_pu_tree_${collabId}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_cloud_ts_${collabId}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_history_${collabId}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_submitted_base_${collabId}`)).toBeNull();
  });

  /**
   * 回归：协作树的归属必须取自 `trees.user_id`。
   *
   * 曾经写成 `ct.owner_user_id`（云端列表根本没有这一列）→ 协作树 ownerUserId
   * 恒为 null → `isDraft()` 为 true → 首次编辑的防抖同步被拦、退出登录也不上传，
   * 用户看到的是「协作者的树永远同步不上去」。列名必须以 fetchCloudTrees 的
   * select 列表为准。
   */
  it("云端独有的协作树：归属取 user_id，不得被当成本机草稿", async () => {
    const { auth, list } = setup({ loggedIn: false });

    svc.fetchCloudTrees.mockResolvedValue([
      {
        id: "collab-cloud-1",
        name: "别人的谱",
        user_id: "owner-1",
        my_role: "editor",
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
        date_calendar: "solar",
        marriage_policy: "plural",
      },
    ]);
    svc.pullTree.mockResolvedValue({
      name: "别人的谱",
      members: TWO_MEMBERS,
      relationships: [],
      titleAliases: {},
      dateCalendar: "solar",
      marriagePolicy: "plural",
      updatedAt: "2026-01-02T00:00:00.000Z",
      contentHash: "h1",
    });

    auth.user = { id: OWNER, email: "o@t.com" };
    await drain();

    const tree = list.trees.find((t) => t.id === "collab-cloud-1");
    expect(tree).toBeTruthy();
    expect(tree.myRole).toBe("editor");
    expect(tree.ownerUserId).toBe("owner-1");
    expect(list.isDraft(tree)).toBe(false);
  });
});
