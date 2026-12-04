import { beforeEach, describe, expect, it } from "vitest";
import {
  STORAGE_SCHEMA_KEY,
  STORAGE_SCHEMA_VERSION,
  ensureStorageSchema,
  takePendingViewSchemeId,
} from "../../src/services/storageSchema.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

describe("storageSchema", () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
  });

  it("首次运行写入当前版本", () => {
    ensureStorageSchema();
    expect(localStorage.getItem(STORAGE_SCHEMA_KEY)).toBe(
      String(STORAGE_SCHEMA_VERSION),
    );
  });

  it("旧 layout/edge 迁移为 pending viewScheme", () => {
    localStorage.setItem(
      "layout",
      JSON.stringify({ layoutMode: "vertical" }),
    );
    localStorage.setItem("edge", JSON.stringify({ edgeStyle: "elbow" }));
    ensureStorageSchema();
    expect(localStorage.getItem("layout")).toBeNull();
    expect(localStorage.getItem("edge")).toBeNull();
    const pending = takePendingViewSchemeId();
    expect(pending).toBe("genealogy-elbow");
    expect(takePendingViewSchemeId()).toBeNull();
  });

  it("已是最新版本时不再迁移", () => {
    localStorage.setItem(STORAGE_SCHEMA_KEY, String(STORAGE_SCHEMA_VERSION));
    localStorage.setItem(
      "layout",
      JSON.stringify({ layoutMode: "vertical" }),
    );
    ensureStorageSchema();
    expect(localStorage.getItem("layout")).toBeTruthy();
  });
});
