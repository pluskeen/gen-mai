import { beforeEach, describe, expect, it } from "vitest";
import {
  STORAGE_SCHEMA_KEY,
  STORAGE_SCHEMA_VERSION,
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
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe("5");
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
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe("5");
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
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe("5");
  });

  it("已是最新版本时不再迁移", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, String(STORAGE_SCHEMA_VERSION));
    localStorage.setItem("zu_pu_tree_t1", "{}");
    ensureStorageSchema();
    expect(localStorage.getItem("zu_pu_tree_t1")).toBe("{}");
  });
});
