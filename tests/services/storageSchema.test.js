import { beforeEach, describe, expect, it } from "vitest";
import {
  STORAGE_SCHEMA_KEY,
  STORAGE_SCHEMA_VERSION,
  TREE_DATA_PREFIXES,
  clearOrphanTreeLocalData,
  clearTreeStorage,
  ensureStorageSchema,
} from "../../src/services/storageSchema.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe("storageSchema", () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
  });

  it("首次运行写入当前版本", () => {
    ensureStorageSchema();
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe(String(STORAGE_SCHEMA_VERSION));
  });

  it("升级到 v3 时清空旧族谱数据与族谱列表，保留无关设置", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, "2");
    localStorage.setItem("zu_pu_tree_t1", "{}");
    localStorage.setItem("zu_pu_history_t1", "[]");
    localStorage.setItem("zu_pu_cloud_ts_t1", "2026-01-01");
    localStorage.setItem("tree-list", "{}");
    localStorage.setItem("viewScheme", "{}");

    ensureStorageSchema();

    expect(localStorage.getItem("zu_pu_tree_t1")).toBeNull();
    expect(localStorage.getItem("zu_pu_history_t1")).toBeNull();
    expect(localStorage.getItem("zu_pu_cloud_ts_t1")).toBeNull();
    expect(localStorage.getItem("tree-list")).toBeNull();
    expect(localStorage.getItem("viewScheme")).toBe("{}");
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe(String(STORAGE_SCHEMA_VERSION));
  });

  it("升级到 v4 时清空旧操作历史，并剔除树数据中的 recycleBin", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, "3");
    localStorage.setItem(
      "zu_pu_tree_t1",
      JSON.stringify({
        members: [{ id: 1, name: "A" }],
        relationships: [],
        recycleBin: [{ recycleId: "x" }],
      }),
    );
    localStorage.setItem("zu_pu_history_t1", JSON.stringify([{ desc: "旧语义" }]));
    localStorage.setItem("zu_pu_cloud_ts_t1", "2026-01-01");

    ensureStorageSchema();

    expect(localStorage.getItem("zu_pu_history_t1")).toBeNull();
    expect(localStorage.getItem("zu_pu_cloud_ts_t1")).toBe("2026-01-01");
    const tree = JSON.parse(localStorage.getItem("zu_pu_tree_t1"));
    expect(tree.members).toHaveLength(1);
    expect(tree.recycleBin).toBeUndefined();
    expect(tree.kinshipMode).toBeUndefined();
    expect(tree.titleAliases).toEqual({});
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe(String(STORAGE_SCHEMA_VERSION));
  });

  it("升级到 v5 时去掉 kinshipMode，补齐 titleAliases，并清空旧历史", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, "4");
    localStorage.setItem(
      "zu_pu_tree_t1",
      JSON.stringify({
        members: [{ id: 1, name: "A" }],
        relationships: [],
        kinshipMode: "guangdong",
      }),
    );
    localStorage.setItem("zu_pu_history_t1", JSON.stringify([{ kinshipMode: "north" }]));

    ensureStorageSchema();

    expect(localStorage.getItem("zu_pu_history_t1")).toBeNull();
    const tree = JSON.parse(localStorage.getItem("zu_pu_tree_t1"));
    expect(tree.kinshipMode).toBeUndefined();
    expect(tree.titleAliases).toEqual({});
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe(String(STORAGE_SCHEMA_VERSION));
  });

  it("升级到 v6 时给旧树补 ownerUserId=null（按草稿处理，登录时再询问归属）", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, "5");
    localStorage.setItem(
      "tree-list",
      JSON.stringify({
        trees: [
          { id: "t1", name: "旧谱一" },
          { id: "t2", name: "旧谱二", ownerUserId: "keep-me" },
        ],
        activeTreeId: "t1",
      }),
    );

    ensureStorageSchema();

    const parsed = JSON.parse(localStorage.getItem("tree-list"));
    expect(parsed.trees[0].ownerUserId).toBeNull();
    // 已有归属的不被覆盖
    expect(parsed.trees[1].ownerUserId).toBe("keep-me");
    expect(parsed.activeTreeId).toBe("t1");
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe(String(STORAGE_SCHEMA_VERSION));
  });

  it("tree-list 内容损坏时不抛异常，直接丢弃该 key", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, "5");
    localStorage.setItem("tree-list", "{not json");

    expect(() => ensureStorageSchema()).not.toThrow();
    expect(localStorage.getItem("tree-list")).toBeNull();
  });

  it("已是最新版本时不再迁移", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, String(STORAGE_SCHEMA_VERSION));
    localStorage.setItem("zu_pu_tree_t1", "{}");
    ensureStorageSchema();
    expect(localStorage.getItem("zu_pu_tree_t1")).toBe("{}");
  });

  it("升级到 v7 时清掉旧的「已合并待同步」清单，族谱内容不动", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, "6");
    localStorage.setItem("zu_pu_tree_t1", JSON.stringify({ members: [{ id: 1 }], relationships: [] }));
    localStorage.setItem("zu_pu_accepted_subs_t1", JSON.stringify(["s1"]));

    ensureStorageSchema();

    expect(localStorage.getItem("zu_pu_accepted_subs_t1")).toBeNull();
    expect(JSON.parse(localStorage.getItem("zu_pu_tree_t1")).members).toEqual([{ id: 1 }]);
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe(String(STORAGE_SCHEMA_VERSION));
  });

  it("clearTreeStorage 按 TREE_DATA_PREFIXES 清光该树所有键，其它树不受影响", () => {
    for (const prefix of TREE_DATA_PREFIXES) localStorage.setItem(`${prefix}t1`, "x");
    localStorage.setItem("zu_pu_tree_t2", "{}");

    clearTreeStorage("t1");

    for (const prefix of TREE_DATA_PREFIXES) {
      expect(localStorage.getItem(`${prefix}t1`)).toBeNull();
    }
    expect(localStorage.getItem("zu_pu_tree_t2")).toBe("{}");
  });

  it("clearTreeStorage 对空 id 不做任何事", () => {
    localStorage.setItem("zu_pu_tree_", "edge");
    clearTreeStorage("");
    clearTreeStorage(null);
    expect(localStorage.getItem("zu_pu_tree_")).toBe("edge");
  });

  it("clearTreeStorage 覆盖的键与孤儿清理口径一致", () => {
    // 新增前缀却忘了同步到清理路径时，这里会失败
    for (const prefix of TREE_DATA_PREFIXES) localStorage.setItem(`${prefix}gone`, "x");
    clearOrphanTreeLocalData([]);
    for (const prefix of TREE_DATA_PREFIXES) {
      expect(localStorage.getItem(`${prefix}gone`)).toBeNull();
    }
  });

  it("清掉已不在列表中的族谱键，保留草稿与无关项", () => {
    localStorage.setItem("zu_pu_tree_draft", "{}");
    localStorage.setItem("zu_pu_cloud_hash_draft", "keep-hash");
    localStorage.setItem("zu_pu_accepted_subs_draft", "[]");
    localStorage.setItem("zu_pu_cloud_hash_gone", "orphan-hash");
    localStorage.setItem("zu_pu_cloud_ts_gone", "ts");
    localStorage.setItem("zu_pu_submitted_base_gone", "{}");
    localStorage.setItem("zu_pu_accepted_subs_gone", "[]");
    localStorage.setItem("viewScheme", "{}");

    clearOrphanTreeLocalData(["draft"]);

    expect(localStorage.getItem("zu_pu_tree_draft")).toBe("{}");
    expect(localStorage.getItem("zu_pu_cloud_hash_draft")).toBe("keep-hash");
    expect(localStorage.getItem("zu_pu_accepted_subs_draft")).toEqual("[]");
    expect(localStorage.getItem("zu_pu_cloud_hash_gone")).toBeNull();
    expect(localStorage.getItem("zu_pu_cloud_ts_gone")).toBeNull();
    expect(localStorage.getItem("zu_pu_submitted_base_gone")).toBeNull();
    expect(localStorage.getItem("zu_pu_accepted_subs_gone")).toBeNull();
    expect(localStorage.getItem("viewScheme")).toBe("{}");
  });
});
