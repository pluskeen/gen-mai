import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 极简 Supabase 查询构造器模拟：只覆盖 syncService.js 用到的链式方法
 * （select/eq/upsert/update/delete/in/single），按 table + 触发的"动词"方法
 * 分发预置的 { data, error } 结果。必须放在 vi.hoisted 里定义，
 * 这样 vi.mock 工厂（会被提升到文件顶部，早于下面的 import）才能引用到它。
 */
const mock = vi.hoisted(() => {
  const calls = [];
  const responses = new Map();

  function setResponse(table, kind, result) {
    responses.set(`${table}:${kind}`, result);
  }

  function resolveKind(methods) {
    if (methods.includes("update")) return "update";
    if (methods.includes("upsert")) return "upsert";
    if (methods.includes("delete")) return "delete";
    if (methods.includes("single")) return "select_single";
    if (methods.includes("select")) return "select";
    return "unknown";
  }

  function builder(table) {
    const methods = [];
    const chain = {};
    ["select", "eq", "upsert", "update", "delete", "in", "order", "single"].forEach((name) => {
      chain[name] = (...args) => {
        methods.push(name);
        calls.push({ table, name, args });
        return chain;
      };
    });
    chain.then = (resolve, reject) => {
      const kind = resolveKind(methods);
      const result = responses.get(`${table}:${kind}`) ?? { data: null, error: null };
      return Promise.resolve(result).then(resolve, reject);
    };
    return chain;
  }

  return { supabase: { from: builder }, calls, setResponse };
});

vi.mock("../../src/services/supabaseClient.js", () => ({
  supabase: mock.supabase,
  isSupabaseConfigured: true,
}));

const { pushTree, SyncConflictError, getLocalCloudTs, setLocalCloudTs } = await import(
  "../../src/services/syncService.js"
);
const { installLocalStorageMock } = await import("../helpers/localStorageMock.js");

installLocalStorageMock();

describe("syncService", () => {
  beforeEach(() => {
    mock.calls.length = 0;
    mock.setResponse("trees", "upsert", { error: null });
    mock.setResponse("trees", "update", { data: [{ id: "t1" }], error: null });
    mock.setResponse("members", "upsert", { error: null });
    mock.setResponse("members", "select", { data: [], error: null });
    mock.setResponse("members", "delete", { error: null });
    mock.setResponse("relationships", "upsert", { error: null });
    mock.setResponse("relationships", "select", { data: [], error: null });
    mock.setResponse("relationships", "delete", { error: null });
    localStorage.clear();
  });

  describe("pushTree", () => {
    const familyData = {
      members: [{ id: 1, name: "A", gender: "male" }],
      relationships: [],
      kinshipMode: "default",
    };

    it("expectedCloudTs 为 null（首次同步/强制推送）时对 trees 做无条件 upsert", async () => {
      const { updatedAt } = await pushTree("t1", "u1", "族谱", familyData, null);

      expect(typeof updatedAt).toBe("string");
      const treesCalls = mock.calls.filter((c) => c.table === "trees");
      expect(treesCalls.map((c) => c.name)).toContain("upsert");
      expect(treesCalls.map((c) => c.name)).not.toContain("update");
    });

    it("expectedCloudTs 命中（云端未被其他设备改写）时用条件更新原子推送成功", async () => {
      const { updatedAt } = await pushTree("t1", "u1", "族谱", familyData, "2026-01-01T00:00:00.000Z");

      expect(typeof updatedAt).toBe("string");
      const treesUpdateCall = mock.calls.find((c) => c.table === "trees" && c.name === "eq" && c.args[0] === "updated_at");
      expect(treesUpdateCall.args[1]).toBe("2026-01-01T00:00:00.000Z");
    });

    it("expectedCloudTs 未命中（云端已被其他设备推送过）时抛出 SyncConflictError，且不再继续处理 members/relationships", async () => {
      mock.setResponse("trees", "update", { data: [], error: null }); // 影响行数 0 = 乐观锁未命中

      await expect(pushTree("t1", "u1", "族谱", familyData, "2026-01-01T00:00:00.000Z")).rejects.toBeInstanceOf(
        SyncConflictError
      );

      // 中止时机验证：trees 的条件更新之后，不应再有任何 members/relationships 请求
      expect(mock.calls.some((c) => c.table === "members")).toBe(false);
      expect(mock.calls.some((c) => c.table === "relationships")).toBe(false);
    });

    it("trees 写入失败时抛出原始 error，而不是包装成 SyncConflictError", async () => {
      const boom = new Error("网络错误");
      mock.setResponse("trees", "upsert", { error: boom });

      await expect(pushTree("t1", "u1", "族谱", familyData, null)).rejects.toBe(boom);
    });

    it("过滤掉引用不存在成员的孤立关系，且云端多余关系会被清理", async () => {
      mock.setResponse("relationships", "select", { data: [{ id: 10 }], error: null });

      await pushTree(
        "t1",
        "u1",
        "族谱",
        {
          members: [{ id: 1, name: "A", gender: "male" }],
          relationships: [{ id: 10, memberId: 1, relatedId: 999, relationType: "father" }],
          kinshipMode: "default",
        },
        null
      );

      // 孤立关系（relatedId=999 不存在）不应被 upsert
      expect(mock.calls.some((c) => c.table === "relationships" && c.name === "upsert")).toBe(false);
      // 云端已存在的关系（id=10）本地已失效，应被删除
      const deleteCall = mock.calls.find((c) => c.table === "relationships" && c.name === "in");
      expect(deleteCall.args[1]).toEqual([10]);
    });

    it("relationships 携带 attrs、trees 携带 marriage_policy 推送", async () => {
      await pushTree(
        "t1",
        "u1",
        "族谱",
        {
          members: [{ id: 1, name: "A", gender: "male" }, { id: 2, name: "B", gender: "female" }],
          relationships: [
            { id: 10, memberId: 1, relatedId: 2, relationType: "spouse", attrs: { orderBy: { 1: 1, 2: 1 } } },
            { id: 11, memberId: 2, relatedId: 1, relationType: "partner" },
          ],
          kinshipMode: "default",
          marriagePolicy: "monogamy",
        },
        null
      );

      const relUpsert = mock.calls.find((c) => c.table === "relationships" && c.name === "upsert");
      expect(relUpsert.args[0].map((r) => r.attrs)).toEqual([{ orderBy: { 1: 1, 2: 1 } }, {}]);
      const treeUpsert = mock.calls.find((c) => c.table === "trees" && c.name === "upsert");
      expect(treeUpsert.args[0].marriage_policy).toBe("monogamy");
    });

    it("members 为空数组时跳过 upsert，但仍清理云端多余成员", async () => {
      mock.setResponse("members", "select", { data: [{ id: 1 }], error: null });

      await pushTree("t1", "u1", "族谱", { members: [], relationships: [], kinshipMode: "default" }, null);

      expect(mock.calls.some((c) => c.table === "members" && c.name === "upsert")).toBe(false);
      const deleteCall = mock.calls.find((c) => c.table === "members" && c.name === "in");
      expect(deleteCall.args[1]).toEqual([1]);
    });
  });

  describe("getLocalCloudTs / setLocalCloudTs", () => {
    it("写入后可读取，未写入时返回 null", () => {
      expect(getLocalCloudTs("t1")).toBeNull();
      setLocalCloudTs("t1", "2026-01-01T00:00:00.000Z");
      expect(getLocalCloudTs("t1")).toBe("2026-01-01T00:00:00.000Z");
    });

    it("ts 为空值时不写入", () => {
      setLocalCloudTs("t1", null);
      expect(getLocalCloudTs("t1")).toBeNull();
    });
  });
});
