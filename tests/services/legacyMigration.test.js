import { beforeEach, describe, expect, it, vi } from "vitest";
import { migrateLegacyFamilyData } from "../../src/services/legacyMigration.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

installLocalStorageMock();

function makeTreeStore(overrides = {}) {
  return {
    members: [],
    relationships: [],
    kinshipMode: "default",
    saveTree: vi.fn(),
    ...overrides,
  };
}

function makeTreeListStore(overrides = {}) {
  return {
    trees: [],
    createTree: vi.fn().mockReturnValue("t1"),
    switchTree: vi.fn(),
    ...overrides,
  };
}

describe("migrateLegacyFamilyData", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("已存在族谱时不做任何事，返回 false", () => {
    const treeStore = makeTreeStore();
    const treeListStore = makeTreeListStore({ trees: [{ id: "existing" }] });

    const migrated = migrateLegacyFamilyData(treeStore, treeListStore);

    expect(migrated).toBe(false);
    expect(treeListStore.createTree).not.toHaveBeenCalled();
    expect(treeListStore.switchTree).not.toHaveBeenCalled();
  });

  it("无族谱且无旧数据时：新建默认家谱并切换，返回 false", () => {
    const treeStore = makeTreeStore();
    const treeListStore = makeTreeListStore();

    const migrated = migrateLegacyFamilyData(treeStore, treeListStore);

    expect(migrated).toBe(false);
    expect(treeListStore.createTree).toHaveBeenCalledWith("默认家谱");
    expect(treeListStore.switchTree).toHaveBeenCalledWith("t1");
  });

  it("无族谱且存在旧 family 数据时：迁移数据、保存、清除旧 key，返回 true", () => {
    localStorage.setItem(
      "family",
      JSON.stringify({ members: [{ id: 1, name: "老王" }], relationships: [{ id: 1 }], kinshipMode: "north" }),
    );
    const treeStore = makeTreeStore();
    const treeListStore = makeTreeListStore();

    const migrated = migrateLegacyFamilyData(treeStore, treeListStore);

    expect(migrated).toBe(true);
    expect(treeStore.members).toEqual([{ id: 1, name: "老王" }]);
    expect(treeStore.relationships).toEqual([{ id: 1 }]);
    expect(treeStore.kinshipMode).toBe("north");
    expect(treeStore.saveTree).toHaveBeenCalledWith("t1");
    expect(localStorage.getItem("family")).toBeNull();
    expect(treeListStore.switchTree).toHaveBeenCalledWith("t1");
  });

  it("旧数据 JSON 解析失败时：忽略迁移，仍新建并切换到默认家谱，返回 false", () => {
    localStorage.setItem("family", "{not valid json");
    const treeStore = makeTreeStore();
    const treeListStore = makeTreeListStore();

    const migrated = migrateLegacyFamilyData(treeStore, treeListStore);

    expect(migrated).toBe(false);
    expect(treeStore.members).toEqual([]);
    expect(localStorage.getItem("family")).toBe("{not valid json");
    expect(treeListStore.switchTree).toHaveBeenCalledWith("t1");
  });
});
