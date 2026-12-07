import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 极简 Supabase 模拟：rpc 记录调用并返回预置结果；查询构造器只覆盖 syncService.js 用到的链式方法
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

  const rpcCalls = [];
  let rpcResult = { data: null, error: null };
  function rpc(fn, args) {
    rpcCalls.push({ fn, args });
    return Promise.resolve(rpcResult);
  }
  function setRpcResult(result) {
    rpcResult = result;
  }

  return { supabase: { from: builder, rpc }, calls, setResponse, rpcCalls, setRpcResult };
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
    mock.rpcCalls.length = 0;
    mock.setRpcResult({ data: "2026-01-02T00:00:00.000Z", error: null });
    localStorage.clear();
  });

  describe("pushTree（整棵族谱经 push_tree 一次事务写入）", () => {
    const familyData = {
      members: [{ id: 1, name: "A", gender: "male" }],
      relationships: [],
      kinshipMode: "default",
    };

    it("把族谱元数据、成员、关系与乐观锁基准一次交给 push_tree，返回云端 updated_at", async () => {
      const { updatedAt } = await pushTree("t1", "族谱", familyData, "2026-01-01T00:00:00.000Z");

      expect(updatedAt).toBe("2026-01-02T00:00:00.000Z");
      expect(mock.rpcCalls).toHaveLength(1);
      const { fn, args } = mock.rpcCalls[0];
      expect(fn).toBe("push_tree");
      expect(args.p_tree).toEqual({
        id: "t1", name: "族谱", kinship_mode: "default", date_calendar: "solar", marriage_policy: "plural",
      });
      expect(args.p_expected_updated_at).toBe("2026-01-01T00:00:00.000Z");
      expect(args.p_members[0]).toMatchObject({ id: 1, name: "A", gender: "male", attrs: {} });
      expect(args.p_members[0]).not.toHaveProperty("tree_id");
      expect(mock.calls).toHaveLength(0);
    });

    it("expectedCloudTs 为 null（首次同步 / 强制推送）时原样传 null", async () => {
      await pushTree("t1", "族谱", familyData, null);
      expect(mock.rpcCalls[0].args.p_expected_updated_at).toBeNull();
    });

    it("push_tree 报乐观锁冲突（GM409）时抛出 SyncConflictError", async () => {
      mock.setRpcResult({ data: null, error: { code: "GM409", message: "sync conflict" } });
      await expect(pushTree("t1", "族谱", familyData, "2026-01-01T00:00:00.000Z")).rejects.toBeInstanceOf(
        SyncConflictError
      );
    });

    it("其他错误原样抛出，而不是包装成 SyncConflictError", async () => {
      const boom = { code: "42501", message: "permission denied" };
      mock.setRpcResult({ data: null, error: boom });
      await expect(pushTree("t1", "族谱", familyData, null)).rejects.toBe(boom);
    });

    it("关系只推送两端都在本族谱、非自环的；同 id 或同一条关系重复时只保留第一条", async () => {
      await pushTree(
        "t1",
        "族谱",
        {
          members: [{ id: 1, name: "A", gender: "male" }, { id: 2, name: "B", gender: "female" }],
          relationships: [
            { id: 10, memberId: 1, relatedId: 2, relationType: "child" },
            { id: 11, memberId: 1, relatedId: 2, relationType: "child" },
            { id: 10, memberId: 2, relatedId: 1, relationType: "spouse" },
            { id: 12, memberId: 1, relatedId: 999, relationType: "child" },
            { id: 13, memberId: 1, relatedId: 1, relationType: "child" },
            { id: 14, memberId: 2, relatedId: 1, relationType: "partner" },
          ],
          kinshipMode: "default",
        },
        null
      );

      expect(mock.rpcCalls[0].args.p_relationships.map((r) => r.id)).toEqual([10, 14]);
    });

    it("关系携带 attrs、成员携带 attrs、族谱携带 marriage_policy", async () => {
      await pushTree(
        "t1",
        "族谱",
        {
          members: [{ id: 1, name: "A", gender: "male", attrs: { generation: "德" } }, { id: 2, name: "B", gender: "female" }],
          relationships: [
            { id: 10, memberId: 1, relatedId: 2, relationType: "spouse", attrs: { orderBy: { 1: 1, 2: 1 } } },
            { id: 11, memberId: 2, relatedId: 1, relationType: "partner" },
          ],
          kinshipMode: "default",
          marriagePolicy: "monogamy",
        },
        null
      );

      const { args } = mock.rpcCalls[0];
      expect(args.p_relationships.map((r) => r.attrs)).toEqual([{ orderBy: { 1: 1, 2: 1 } }, {}]);
      expect(args.p_members.map((m) => m.attrs)).toEqual([{ generation: "德" }, {}]);
      expect(args.p_tree.marriage_policy).toBe("monogamy");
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
