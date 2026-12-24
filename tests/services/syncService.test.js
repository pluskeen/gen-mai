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

const {
  pushTree,
  ResolveMismatchError,
  SyncConflictError,
  TreePayloadInvalidError,
  getLocalCloudTs,
  setLocalCloudTs,
  generateShareToken,
  getShareToken,
  revokeShareToken,
  updateTreeMeta,
  pullTree,
} = await import("../../src/services/syncService.js");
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
      titleAliases: {},
    };

    it("把族谱元数据、成员、关系与乐观锁基准一次交给 push_tree，返回云端 updated_at", async () => {
      const { updatedAt } = await pushTree("t1", "族谱", familyData, "2026-01-01T00:00:00.000Z");

      expect(updatedAt).toBe("2026-01-02T00:00:00.000Z");
      expect(mock.rpcCalls).toHaveLength(1);
      const { fn, args } = mock.rpcCalls[0];
      expect(fn).toBe("push_tree");
      expect(args.p_tree).toEqual({
        id: "t1", name: "族谱", title_aliases: {}, date_calendar: "solar", marriage_policy: "plural",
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

    it("结案清单里有包已被别处处理（GM426）时抛出 ResolveMismatchError", async () => {
      mock.setRpcResult({
        data: null,
        error: { code: "GM426", message: "resolving submissions mismatch" },
      });
      const err = await pushTree("t1", "族谱", familyData, "2026-01-01T00:00:00.000Z", {
        resolvingSubmissionIds: ["s1"],
      }).catch(e => e);
      expect(err).toBeInstanceOf(ResolveMismatchError);
      expect(err.code).toBe("RESOLVE_MISMATCH");
    });

    it("常规推送不带结案清单；接受与拒绝分别走 p_resolving / p_rejecting", async () => {
      await pushTree("t1", "族谱", familyData, null);
      expect(mock.rpcCalls[0].args.p_resolving).toBeNull();
      expect(mock.rpcCalls[0].args.p_rejecting).toBeNull();

      await pushTree("t1", "族谱", familyData, null, { resolvingSubmissionIds: ["s1", "s2"] });
      expect(mock.rpcCalls[1].args.p_resolving).toEqual(["s1", "s2"]);

      await pushTree("t1", "族谱", familyData, null, {
        rejectingSubmissions: [{ id: "s3", note: "  不合适  " }, { id: "s4" }],
      });
      expect(mock.rpcCalls[2].args.p_rejecting).toEqual([
        { id: "s3", note: "不合适" },
        { id: "s4", note: null },
      ]);

      // 空数组等价于「没有要结案的包」，不能变成「结案全部」
      await pushTree("t1", "族谱", familyData, null, {
        resolvingSubmissionIds: [],
        rejectingSubmissions: [],
      });
      expect(mock.rpcCalls[3].args.p_resolving).toBeNull();
      expect(mock.rpcCalls[3].args.p_rejecting).toBeNull();
    });

    it("服务端结构校验失败（22023 + DETAIL JSON）时抛出 TreePayloadInvalidError", async () => {
      const problems = [
        { code: "GT001", message: "关系引用了不存在的成员", items: [{ relationId: 9 }] },
        { code: "GT003", message: "存在重复关系", items: [{ memberId: 1 }, { memberId: 2 }] },
      ];
      mock.setRpcResult({
        data: null,
        error: { code: "22023", message: "tree payload is invalid", details: JSON.stringify(problems) },
      });
      const err = await pushTree("t1", "族谱", familyData, "2026-01-01T00:00:00.000Z").catch(e => e);
      expect(err).toBeInstanceOf(TreePayloadInvalidError);
      expect(err.problems).toHaveLength(2);
      // summary 应把每类问题及数量拼成人话
      expect(err.summary).toContain("关系引用了不存在的成员（1 处）");
      expect(err.summary).toContain("存在重复关系（2 处）");
    });

    it("DETAIL 不是合法 JSON 时 problems 退化为空数组，不抛解析错误", async () => {
      mock.setRpcResult({
        data: null,
        error: { code: "22023", message: "tree payload is invalid", details: "not-json" },
      });
      const err = await pushTree("t1", "族谱", familyData, null).catch(e => e);
      expect(err).toBeInstanceOf(TreePayloadInvalidError);
      expect(err.problems).toEqual([]);
      expect(err.summary).toBe("数据校验未通过");
    });

    it("22023 但 DETAIL 缺失时仍给出兜底文案", async () => {
      mock.setRpcResult({ data: null, error: { code: "22023", message: "invalid" } });
      const err = await pushTree("t1", "族谱", familyData, null).catch(e => e);
      expect(err).toBeInstanceOf(TreePayloadInvalidError);
      expect(err.summary).toBe("数据校验未通过");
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
          titleAliases: {},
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
          titleAliases: {},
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

  // 分享配置已从 trees 拆到 tree_share_settings（含密码哈希，仅 owner 经 RPC 可达）。
  // 以下用例锁住「读侧不再直接访问 trees.share_*」这一收敛，防止回归到列级泄露。
  describe("只读分享：一律经 owner RPC，不再直读写 trees.share_*", () => {
    it("generateShareToken 走 set_tree_share，且不直写 trees 表", async () => {
      mock.setRpcResult({ data: { token: "tok-1" }, error: null });
      const token = await generateShareToken("t1", 5, ["phones"], "hash123");

      expect(token).toBe("tok-1");
      expect(mock.rpcCalls).toHaveLength(1);
      expect(mock.rpcCalls[0].fn).toBe("set_tree_share");
      expect(mock.rpcCalls[0].args).toEqual({
        p_tree_id: "t1",
        p_expires_in_days: 5,
        p_hidden_fields: ["phones"],
        p_password_hash: "hash123",
      });
      expect(mock.calls.filter((c) => c.name === "update")).toHaveLength(0);
    });

    it("RPC 未返回 token 时提示先同步，而不是静默成功", async () => {
      mock.setRpcResult({ data: null, error: null });
      await expect(generateShareToken("t1")).rejects.toThrow("请先");
    });

    it("getShareToken 走 get_tree_share，并把 snake_case 结果映射为 camelCase", async () => {
      mock.setRpcResult({
        data: {
          token: "tok-1",
          expiresAt: "2026-01-01T00:00:00.000Z",
          hiddenFields: ["phones"],
          hasPassword: true,
          accessCount: 3,
          lastAccessedAt: null,
        },
        error: null,
      });
      const info = await getShareToken("t1");

      expect(mock.rpcCalls[0].fn).toBe("get_tree_share");
      expect(info).toMatchObject({
        token: "tok-1",
        hiddenFields: ["phones"],
        hasPassword: true,
        accessCount: 3,
      });
      expect(mock.calls.filter((c) => c.name === "select")).toHaveLength(0);
    });

    it("未开启分享时 getShareToken 返回 null", async () => {
      mock.setRpcResult({ data: null, error: null });
      expect(await getShareToken("t1")).toBeNull();
    });

    it("revokeShareToken 走 revoke_tree_share", async () => {
      mock.setRpcResult({ data: true, error: null });
      await revokeShareToken("t1");
      expect(mock.rpcCalls[0]).toMatchObject({ fn: "revoke_tree_share", args: { p_tree_id: "t1" } });
      expect(mock.calls.filter((c) => c.name === "update")).toHaveLength(0);
    });

    it("RPC 报非 owner（42501）时原样抛错，便于 UI 提示", async () => {
      const denied = { code: "42501", message: "only tree owner can manage share" };
      mock.setRpcResult({ data: null, error: denied });
      await expect(generateShareToken("t1")).rejects.toBe(denied);
    });
  });

  // updated_at 已收回写权限，版本号由数据库触发器单调推进；
  // 客户端若再携带 updated_at，会被 42501 拒绝，所以 updateTreeMeta 必须只发内容列。
  describe("updateTreeMeta：不得携带 updated_at", () => {
    it("owner 只提交内容列，不发送 updated_at", async () => {
      mock.setResponse("trees", "update", {
        data: [{ id: "t1", updated_at: "2026-01-02T00:00:00.000Z" }],
        error: null,
      });
      const { updatedAt } = await updateTreeMeta("t1", {
        name: "新名",
        dateCalendar: "lunar",
        marriagePolicy: "monogamy",
      });

      expect(updatedAt).toBe("2026-01-02T00:00:00.000Z");
      const updateCall = mock.calls.find((c) => c.table === "trees" && c.name === "update");
      expect(updateCall.args[0]).toEqual({
        name: "新名",
        date_calendar: "lunar",
        marriage_policy: "monogamy",
      });
      expect(updateCall.args[0]).not.toHaveProperty("updated_at");
    });

    it("owner 可同时改名称、日期与婚姻制度", async () => {
      mock.setResponse("trees", "update", { data: [{ id: "t1", updated_at: "x" }], error: null });
      await updateTreeMeta("t1", {
        name: "改名",
        dateCalendar: "lunar",
        marriagePolicy: "monogamy",
      });

      const patch = mock.calls.find((c) => c.table === "trees" && c.name === "update").args[0];
      expect(patch).toEqual({ name: "改名", date_calendar: "lunar", marriage_policy: "monogamy" });
    });
  });

  describe("pullTree（成员 / 关系查询失败不得当成空树）", () => {
    const treeRow = {
      id: "t1",
      user_id: "u1",
      name: "族谱",
      title_aliases: {},
      date_calendar: "solar",
      marriage_policy: "plural",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-02T00:00:00.000Z",
      content_hash: "abc",
    };

    function seedOkPull() {
      mock.setResponse("trees", "select_single", { data: treeRow, error: null });
      mock.setResponse("members", "select", {
        data: [{ id: 1, name: "甲", gender: "male", phones: [], attrs: {} }],
        error: null,
      });
      mock.setResponse("relationships", "select", { data: [], error: null });
    }

    it("三路都成功时返回成员与关系", async () => {
      seedOkPull();
      const data = await pullTree("t1");
      expect(data.members).toHaveLength(1);
      expect(data.members[0].name).toBe("甲");
      expect(data.relationships).toEqual([]);
      expect(data.contentHash).toBe("abc");
    });

    it("members 查询失败时抛错，不返回空成员列表", async () => {
      seedOkPull();
      mock.setResponse("members", "select", {
        data: null,
        error: { message: "members unavailable" },
      });
      await expect(pullTree("t1")).rejects.toMatchObject({ message: "members unavailable" });
    });

    it("relationships 查询失败时抛错，不返回空关系列表", async () => {
      seedOkPull();
      mock.setResponse("relationships", "select", {
        data: null,
        error: { message: "rels unavailable" },
      });
      await expect(pullTree("t1")).rejects.toMatchObject({ message: "rels unavailable" });
    });
  });
});
