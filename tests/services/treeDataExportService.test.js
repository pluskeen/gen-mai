import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyImport, parseImportFile } from "../../src/services/treeDataExportService.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

installLocalStorageMock();

describe("exportService", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe("parseImportFile", () => {
    it("payload 不是 { trees: [...] } 时抛出错误", () => {
      expect(() => parseImportFile(JSON.stringify({}), { trees: [] })).toThrow("无效的族谱数据文件");
      expect(() => parseImportFile(JSON.stringify({ trees: [] }), { trees: [] })).toThrow("无效的族谱数据文件");
    });

    it("含已不支持的关系类型（旧版本备份）时整体拒绝", () => {
      const jsonText = JSON.stringify({
        trees: [{ id: "t1", members: [], relationships: [{ id: 1, memberId: 1, relatedId: 2, relationType: "father" }] }],
      });
      expect(() => parseImportFile(jsonText, { trees: [] })).toThrow("旧版本");
    });

    it("本地不存在的 tree id 归入 toImport，已存在的归入 conflicts", () => {
      const jsonText = JSON.stringify({
        trees: [
          { id: "t1", name: "旧的", members: [], relationships: [] },
          { id: "t2", name: "新的", members: [], relationships: [] },
        ],
      });
      const { toImport, conflicts } = parseImportFile(jsonText, { trees: [{ id: "t1" }] });

      expect(toImport.map((t) => t.id)).toEqual(["t2"]);
      expect(conflicts.map((t) => t.id)).toEqual(["t1"]);
    });

    it("旧格式缺失字段时补全默认值", () => {
      const jsonText = JSON.stringify({ trees: [{}] });
      const { toImport } = parseImportFile(jsonText, { trees: [] });

      expect(toImport[0]).toEqual({
        id: null,
        name: "导入的族谱",
        dateCalendar: "solar",
        marriagePolicy: "plural",
        titleAliases: {},
        members: [],
        relationships: [],
      });
    });

    it("保留 dateCalendar 偏好", () => {
      const jsonText = JSON.stringify({
        trees: [{ id: "t9", name: "农历谱", dateCalendar: "lunar", members: [], relationships: [] }],
      });
      const { toImport } = parseImportFile(jsonText, { trees: [] });
      expect(toImport[0].dateCalendar).toBe("lunar");
    });
  });

  describe("applyImport", () => {
    const baseTree = {
      id: "t1",
      name: "族谱A",
      dateCalendar: "lunar",
      marriagePolicy: "monogamy",
      titleAliases: { f: "爹" },
      members: [{ id: 1 }],
      relationships: [],
    };

    function mockStore(overrides = {}) {
      return {
        renameTree: vi.fn(),
        updateTreeSettings: vi.fn(),
        createTree: vi.fn().mockReturnValue("new-id"),
        ...overrides,
      };
    }

    it("overwrite 模式：覆盖本地数据并更新设置，保留原 id", () => {
      const treeListStore = mockStore();

      const result = applyImport(baseTree, treeListStore, "overwrite");

      expect(result).toEqual({ id: "t1", name: "族谱A" });
      expect(treeListStore.updateTreeSettings).toHaveBeenCalledWith("t1", {
        name: "族谱A",
        dateCalendar: "lunar",
        marriagePolicy: "monogamy",
      });
      expect(JSON.parse(localStorage.getItem("zu_pu_tree_t1")).titleAliases).toEqual({ f: "爹" });
    });

    it("duplicate 模式：新建副本 id，名称追加 (导入)", () => {
      const treeListStore = mockStore({
        createTree: vi.fn().mockReturnValue("new-id"),
      });

      const result = applyImport(baseTree, treeListStore, "duplicate");

      expect(result).toEqual({ id: "new-id", name: "族谱A(导入)" });
      expect(treeListStore.createTree).toHaveBeenCalledWith("族谱A(导入)", {
        dateCalendar: "lunar",
        marriagePolicy: "monogamy",
        ownerUserId: null,
      });
      expect(localStorage.getItem("zu_pu_tree_new-id")).not.toBeNull();
    });

    it("new 模式：即使文件带原 id 也生成新 id（避免与其他账号已上云的同 id 族谱冲突）", () => {
      const treeListStore = mockStore({
        createTree: vi.fn().mockReturnValue("gen-id"),
      });

      const result = applyImport(baseTree, treeListStore, "new");

      expect(result).toEqual({ id: "gen-id", name: "族谱A" });
      expect(treeListStore.createTree).toHaveBeenCalledWith("族谱A", {
        dateCalendar: "lunar",
        marriagePolicy: "monogamy",
        ownerUserId: null,
      });
      expect(localStorage.getItem("zu_pu_tree_gen-id")).not.toBeNull();
    });

    it("传入 ownerUserId 时，导入的树归到该账号", () => {
      const treeListStore = mockStore({
        createTree: vi.fn().mockReturnValue("owned-id"),
      });

      applyImport(baseTree, treeListStore, "new", { ownerUserId: "user-123" });

      expect(treeListStore.createTree).toHaveBeenCalledWith("族谱A", {
        dateCalendar: "lunar",
        marriagePolicy: "monogamy",
        ownerUserId: "user-123",
      });
    });

    it("同名族谱已存在时自动改名，避免撞上 trees_user_name_unique", () => {
      const taken = new Set(["族谱A", "族谱A(导入)"]);
      const treeListStore = mockStore({
        createTree: vi.fn().mockReturnValue("fresh-id"),
        hasTreeNameConflict: vi.fn((n) => taken.has(n)),
      });

      const result = applyImport(baseTree, treeListStore, "new", { ownerUserId: "user-123" });

      expect(result.name).toBe("族谱A(导入 2)");
      expect(treeListStore.createTree).toHaveBeenCalledWith(
        "族谱A(导入 2)",
        expect.objectContaining({ ownerUserId: "user-123" }),
      );
    });

    it("草稿导入（无账号）不做重名避让", () => {
      const treeListStore = mockStore({
        createTree: vi.fn().mockReturnValue("draft-id"),
        hasTreeNameConflict: vi.fn(() => true),
      });

      const result = applyImport(baseTree, treeListStore, "new");

      expect(result.name).toBe("族谱A");
      expect(treeListStore.hasTreeNameConflict).not.toHaveBeenCalled();
    });
  });
});
