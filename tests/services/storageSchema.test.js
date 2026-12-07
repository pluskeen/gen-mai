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
  });

  it("已是最新版本时不再迁移", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, String(STORAGE_SCHEMA_VERSION));
    localStorage.setItem("zu_pu_tree_t1", "{}");
    ensureStorageSchema();
    expect(localStorage.getItem("zu_pu_tree_t1")).toBe("{}");
  });
});
