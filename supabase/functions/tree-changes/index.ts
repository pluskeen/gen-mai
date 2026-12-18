// @ts-nocheck
/**
 * tree-changes：协作变更审合的唯一读写入口。
 *
 * 正式树（trees / members / relationships）只接受 owner 经 push_tree 发布；
 * 协作者的改动先提交到这里，由 owner 整包审合，写入 owner 本机后 push。
 *
 * action（全部 POST + { action }）：
 *   submit      editor  提交变更包（校验协作身份 + 基线 + 依赖完整性）
 *   list        owner / editor  列表（owner 按作者分组；editor 仅自己的包）
 *   get         owner / 作者    包头 + 全部条目
 *   withdraw    author  仅 pending 可整包撤回
 *   resolveAll  owner   整包接受 / 拒绝，当场写状态（§11）
 *
 * 状态模型（§11）：状态只存在提交上，条目不带状态。
 *   pending → accepted（内容已写入 owner 本地）/ rejected / withdrawn
 * 「已发布」不单独存：accepted 且 resolved_at < trees.updated_at 即为已发布。
 *
 * 因此 resolveAll 不再需要 appliedUpdatedAt，也不再校验「是否已发布」：
 * accepted 表示「已写进 owner 本地」，发布与否由时间推导，写状态即事实。
 * 对应地，发布闸门必须把 accepted 也算进去（见 init_schema 的 push_tree）。
 *
 * 错误码（前端按码给文案，不要匹配 message）：
 *   INVALID_PARAMS / UNAUTHORIZED / TREE_NOT_FOUND / NOT_COLLABORATOR
 *   NOT_TREE_OWNER / BASE_STALE / SUBMISSION_NOT_FOUND
 *   SUBMISSION_NOT_PENDING / ITEM_NOT_PENDING / ORDER_LOCKED
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { checkDependencies } from "./checkDependencies.ts";
import type { ChangeItem } from "./checkDependencies.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/** 单包条目上限：超出由前端分批提交（每批独立 submission） */
const MAX_ITEMS_PER_SUBMISSION = 500;
/** 单包请求体上限（字节）：只放差异，不放整树 */
const MAX_BODY_BYTES = 1024 * 1024;

const ITEM_KINDS = new Set([
  "member_add",
  "member_update",
  "member_delete",
  "relation_add",
  "relation_update",
  "relation_delete",
  "alias_update",
]);

const SUBMISSION_STATUSES = new Set([
  "pending",
  "accepted",
  "rejected",
  "withdrawn",
]);

function requireDefaultKey(envName: string): string {
  const raw = Deno.env.get(envName);
  if (!raw) throw new Error(`Missing ${envName}`);
  const map = JSON.parse(raw);
  const key = map?.default;
  if (typeof key !== "string" || !key) {
    throw new Error(`${envName} has no "default" entry`);
  }
  return key;
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function errorResponse(status: number, error: string, message: string) {
  return jsonResponse({ error, message }, status);
}

async function requireUser(req: Request, supabaseUrl: string) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return { user: null, error: errorResponse(401, "UNAUTHORIZED", "未登录") };
  }
  const publishableKey = requireDefaultKey("SUPABASE_PUBLISHABLE_KEYS");
  const supabaseUser = createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
    error: userErr,
  } = await supabaseUser.auth.getUser();
  if (userErr || !user) {
    return { user: null, error: errorResponse(401, "UNAUTHORIZED", "登录已失效") };
  }
  return { user, error: null };
}

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseLimit(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 50;
  return Math.min(Math.floor(n), 200);
}

function isPlainObject(value: unknown): boolean {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function toMemberId(value: unknown): number | null {
  // 注意 Number(null) === 0、Number('') === 0，都会伪装成合法 id 0。
  // 显式排除「空值」，避免下游把 0 当成真实成员 id。
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// ── 数据读取 ──────────────────────────────────────────────────

async function loadTree(admin: any, treeId: string) {
  const { data, error } = await admin
    .from("trees")
    .select("id, user_id, name, updated_at, content_hash")
    .eq("id", treeId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

/** 返回 { role: 'owner' | 'editor' | null, tree } */
async function resolveAccess(admin: any, treeId: string, userId: string) {
  const tree = await loadTree(admin, treeId);
  if (!tree) return { role: null, tree: null };
  if (tree.user_id === userId) return { role: "owner", tree };

  const { data, error } = await admin
    .from("tree_collaborators")
    .select("role")
    .eq("tree_id", treeId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return { role: data ? "editor" : null, tree };
}

async function loadSubmission(admin: any, submissionId: string) {
  const { data, error } = await admin
    .from("tree_change_submissions")
    .select("id, tree_id, author_id, based_on_updated_at, based_on_hash, status, created_at, resolved_at")
    .eq("id", submissionId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

async function loadItems(admin: any, submissionIds: string[]) {
  if (!submissionIds.length) return [];
  const { data, error } = await admin
    .from("tree_change_items")
    .select(
      "id, submission_id, sort_index, kind, target_member_id, target_relation_id, before, after",
    )
    .in("submission_id", submissionIds)
    .order("sort_index", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

/** 审合列表作者标识：完整邮箱（无邮箱时退回昵称） */
async function resolveUserDisplayName(admin: any, userId: string): Promise<string | null> {
  try {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error) return null;
    const user = data?.user;
    if (!user) return null;
    const email = typeof user.email === "string" ? user.email.trim() : "";
    if (email) return email;
    const nickname =
      typeof user.user_metadata?.nickname === "string"
        ? user.user_metadata.nickname.trim()
        : "";
    return nickname || null;
  } catch {
    return null;
  }
}

// ── 形状 ──────────────────────────────────────────────────────

function shapeItem(row: any) {
  return {
    id: row.id,
    kind: row.kind,
    targetMemberId: row.target_member_id,
    targetRelationId: row.target_relation_id,
    before: row.before ?? {},
    after: row.after ?? {},
  };
}

function shapeSubmission(row: any, items: any[]) {
  return {
    id: row.id,
    treeId: row.tree_id,
    authorId: row.author_id,
    // 时间戳字符串原样透传：前端禁止 new Date()/toISOString()
    basedOnUpdatedAt: row.based_on_updated_at,
    // 内容指纹：判定「是否陈旧」的正确依据（时间戳会被无变化的推送推进）
    basedOnHash: row.based_on_hash ?? null,
    // 状态直接存库，不再由条目派生（§11）
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? null,
    total: items.length,
    items: items.map(shapeItem),
  };
}

// ── 提交校验 ──────────────────────────────────────────────────

/**
 * 校验并规范化单条变更。
 * 用 `ok` 做可辨识字段：成功分支带 item，失败分支带 error。
 * 这样调用方 `if (!r.ok)` 之后就能安全访问 item。
 */
type NormalizedItem =
  | { ok: true; item: ChangeItem }
  | { ok: false; error: string };

function normalizeItem(raw: any, index: number): NormalizedItem {
  if (!isPlainObject(raw)) {
    return { ok: false, error: `第 ${index + 1} 条格式无效` };
  }
  const kind = trimmed(raw.kind);
  if (!ITEM_KINDS.has(kind)) {
    return { ok: false, error: `第 ${index + 1} 条类型无效` };
  }
  if (!isPlainObject(raw.after)) {
    return { ok: false, error: `第 ${index + 1} 条缺少目标值` };
  }
  const before = raw.before === undefined ? {} : raw.before;
  if (!isPlainObject(before)) {
    return { ok: false, error: `第 ${index + 1} 条原值格式无效` };
  }

  const needsMember = kind.startsWith("member_") || kind === "alias_update";
  const needsRelation = kind.startsWith("relation_");
  const memberId = toMemberId(raw.targetMemberId);
  const relationId = toMemberId(raw.targetRelationId);

  if (needsMember && memberId === null) {
    return { ok: false, error: `第 ${index + 1} 条缺少成员 id` };
  }
  if (needsRelation && relationId === null) {
    return { ok: false, error: `第 ${index + 1} 条缺少关系 id` };
  }

  return {
    ok: true,
    item: {
      sort_index: index,
      kind,
      target_member_id: memberId,
      target_relation_id: relationId,
      before,
      after: raw.after,
      status: "pending",
    },
  };
}

/**
 * 同包内依赖完整性（静态检查）见 ./checkDependencies.ts ——
 * 抽成独立模块以便单测，逻辑与原先一致。
 * 跨包依赖（依赖项在正式树或其他待审包里）不在提交阶段判。
 */

// ── submit ────────────────────────────────────────────────────

async function handleSubmit(admin: any, user: any, body: any, bodyBytes: number) {
  const treeId = trimmed(body?.treeId);
  const basedOn = trimmed(body?.basedOnUpdatedAt);
  const basedOnHash = trimmed(body?.basedOnHash);
  const rawItems = Array.isArray(body?.items) ? body.items : null;

  if (bodyBytes > MAX_BODY_BYTES) {
    return errorResponse(413, "INVALID_PARAMS", "提交内容过大，请分批提交");
  }
  if (!treeId) return errorResponse(400, "INVALID_PARAMS", "缺少 treeId");
  if (!basedOn) return errorResponse(400, "INVALID_PARAMS", "缺少 basedOnUpdatedAt");
  if (!rawItems || rawItems.length === 0) {
    return errorResponse(400, "INVALID_PARAMS", "没有需要提交的改动");
  }
  if (rawItems.length > MAX_ITEMS_PER_SUBMISSION) {
    return errorResponse(
      400,
      "INVALID_PARAMS",
      `单次最多 ${MAX_ITEMS_PER_SUBMISSION} 条，请分批提交`,
    );
  }

  const { role, tree } = await resolveAccess(admin, treeId, user.id);
  if (!tree) return errorResponse(404, "TREE_NOT_FOUND", "族谱不存在");
  if (role !== "editor") {
    // owner 直接改本机，不需要提交变更包
    return errorResponse(403, "NOT_COLLABORATOR", "仅该族谱的协作者可提交变更");
  }

  // 基线必须是当前正式版。
  // 优先用内容指纹判定：时间戳会被「无变化的推送」推进（已修复为幂等，
  // 但历史数据与新老客户端混跑时仍可能偏移），指纹只随内容变化。
  // basedOnHash 缺省时回退到时间戳比较，兼容尚未升级的客户端。
  const staleByHash = basedOnHash && tree.content_hash
    ? basedOnHash !== tree.content_hash
    : basedOn !== tree.updated_at;
  if (staleByHash) {
    return errorResponse(409, "BASE_STALE", "云端已更新，请先合并再提交");
  }

  const items: ChangeItem[] = [];
  for (let i = 0; i < rawItems.length; i += 1) {
    const normalized = normalizeItem(rawItems[i], i);
    if (!normalized.ok) {
      return errorResponse(400, "INVALID_PARAMS", normalized.error);
    }
    items.push(normalized.item);
  }

  // 只做包内一致性校验。刻意不查正式树成员：
  // 提交是相对基线的全量差集，连续提交时本包的关系可以合法地指向
  // 前一个包新增、尚未审合的成员 —— 那类悬空由接受时 planClosure
  // 与发布时 GT001 兜底，不能在提交阶段拦。
  const depError = checkDependencies(items);
  if (depError.error) {
    return errorResponse(400, "INVALID_PARAMS", depError.error);
  }

  const { data: submission, error: subErr } = await admin
    .from("tree_change_submissions")
    .insert({
      tree_id: treeId,
      author_id: user.id,
      based_on_updated_at: basedOn,
      based_on_hash: basedOnHash || tree.content_hash || null,
      status: "pending",
    })
    .select("id, tree_id, author_id, based_on_updated_at, based_on_hash, status, created_at")
    .single();
  if (subErr) throw subErr;

  const rows = items.map((it) => ({ ...it, submission_id: submission.id }));
  // 必须 .select()：id 由数据库生成，不回传的话 shapeSubmission 里
  // 每条 item 的 id 都是 undefined，前端拿到提交响应后无法再引用具体条目。
  const { data: insertedItems, error: itemErr } = await admin
    .from("tree_change_items")
    .insert(rows)
    .select("id, submission_id, sort_index, kind, target_member_id, target_relation_id, before, after");
  if (itemErr) {
    // 包与条目同生共死：条目失败就清掉残包，避免空包进审合列表
    await admin.from("tree_change_submissions").delete().eq("id", submission.id);
    throw itemErr;
  }

  const nowIso = new Date().toISOString();
  return jsonResponse({
    submission: shapeSubmission(
      { ...submission, resolved_at: null },
      (insertedItems ?? []).sort((a: any, b: any) => a.sort_index - b.sort_index),
    ),
    createdAt: nowIso,
  });
}

// ── list ──────────────────────────────────────────────────────

async function handleList(admin: any, user: any, body: any) {
  const treeId = trimmed(body?.treeId);
  if (!treeId) return errorResponse(400, "INVALID_PARAMS", "缺少 treeId");

  const { role, tree } = await resolveAccess(admin, treeId, user.id);
  if (!tree) return errorResponse(404, "TREE_NOT_FOUND", "族谱不存在");
  if (!role) return errorResponse(403, "NOT_COLLABORATOR", "无权查看该族谱的变更");

  const limit = parseLimit(body?.limit);
  const cursor = trimmed(body?.cursor);
  const statusFilter = trimmed(body?.status);

  let query = admin
    .from("tree_change_submissions")
    .select("id, tree_id, author_id, based_on_updated_at, based_on_hash, status, created_at, resolved_at")
    .eq("tree_id", treeId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (role === "editor") query = query.eq("author_id", user.id);
  if (statusFilter && SUBMISSION_STATUSES.has(statusFilter)) {
    query = query.eq("status", statusFilter);
  }

  // owner 侧可见性（§11.2 / §11.4 ②）：
  //   · pending 一律可见 —— 提交插入与闸门查询不在同一事务，存在极窄竞态
  //     （包在闸门检查后、push 提交前插入）。若按时间过滤掉，owner 既看不到
  //     又发不了布，直接死锁。
  //   · 已结案的，只在「结案时间晚于最近一次发布」时可见 —— 早于发布时刻的
  //     内容必然已经在正式版里，不需要再处理。
  // 注意用 resolved_at 而不是 created_at 判定：accepted 但尚未发布的包，
  // 其 created_at 可能早于 updated_at，按 created_at 会被误隐藏。
  if (role === "owner" && !cursor) {
    const publishedAt = tree.updated_at;
    query = query.or(`status.eq.pending,resolved_at.gt."${publishedAt}"`);
  }

  if (cursor) query = query.lt("created_at", cursor);

  const { data: submissions, error } = await query;
  if (error) throw error;

  const rows = submissions ?? [];
  const items = await loadItems(admin, rows.map((s: any) => s.id));
  const bySubmission = new Map();
  for (const it of items) {
    if (!bySubmission.has(it.submission_id)) bySubmission.set(it.submission_id, []);
    bySubmission.get(it.submission_id).push(it);
  }

  const shaped = rows.map((s: any) => shapeSubmission(s, bySubmission.get(s.id) ?? []));

  if (role === "owner") {
    // 不同协作者互不糅合：按作者分组；组内按提交时间正序（早 → 晚），与前端审合顺序一致
    const grouped = new Map();
    for (const s of shaped) {
      if (!grouped.has(s.authorId)) grouped.set(s.authorId, []);
      grouped.get(s.authorId).push(s);
    }

    // 作者是否仍在协作中。
    // 离开 / 被移除都是直接 DELETE tree_collaborators 那一行，历史变更包会
    // 保留下来，所以「不在表里」= 已离开。一次查询覆盖所有作者，避免 N+1。
    const authorIds = [...grouped.keys()];
    const activeIds = new Set<string>();
    if (authorIds.length) {
      const { data: active, error: activeErr } = await admin
        .from("tree_collaborators")
        .select("user_id")
        .eq("tree_id", treeId)
        .in("user_id", authorIds);
      if (activeErr) throw activeErr;
      for (const row of active ?? []) activeIds.add(row.user_id);
    }

    const groups = [];
    for (const [authorId, list] of grouped) {
      list.sort((a: any, b: any) => {
        const ta = new Date(a.createdAt).getTime();
        const tb = new Date(b.createdAt).getTime();
        if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
        if (Number.isNaN(ta)) return 1;
        if (Number.isNaN(tb)) return -1;
        return ta - tb;
      });
      groups.push({
        authorId,
        authorName: (await resolveUserDisplayName(admin, authorId)) ?? "协作者",
        // owner 自己也可能在包里出现（owner 不用提交，但保留判断以防御）
        authorActive: activeIds.has(authorId) || authorId === tree.user_id,
        submissions: list,
      });
    }
    return jsonResponse({
      role,
      // 当前正式版时间戳：前端据此判断包是否陈旧（字符串比较）
      updatedAt: tree.updated_at,
      // 当前正式版内容指纹：陈旧判定的正确依据
      contentHash: tree.content_hash ?? null,
      groups,
      nextCursor: rows.length === limit ? rows[rows.length - 1].created_at : null,
    });
  }

  return jsonResponse({
    role,
    updatedAt: tree.updated_at,
    contentHash: tree.content_hash ?? null,
    submissions: shaped,
    nextCursor: rows.length === limit ? rows[rows.length - 1].created_at : null,
  });
}

// ── get ───────────────────────────────────────────────────────

async function handleGet(admin: any, user: any, body: any) {
  const submissionId = trimmed(body?.submissionId);
  if (!submissionId) return errorResponse(400, "INVALID_PARAMS", "缺少 submissionId");

  const submission = await loadSubmission(admin, submissionId);
  if (!submission) {
    return errorResponse(404, "SUBMISSION_NOT_FOUND", "变更包不存在");
  }

  const { role } = await resolveAccess(admin, submission.tree_id, user.id);
  const isAuthor = submission.author_id === user.id;
  if (role !== "owner" && !isAuthor) {
    return errorResponse(403, "NOT_TREE_OWNER", "无权查看该变更包");
  }

  const items = await loadItems(admin, [submission.id]);
  const tree = await loadTree(admin, submission.tree_id);

  return jsonResponse({
    role: role ?? "editor",
    treeUpdatedAt: tree?.updated_at ?? null,
    submission: shapeSubmission(submission, items),
  });
}

// ── withdraw ──────────────────────────────────────────────────

async function handleWithdraw(admin: any, user: any, body: any) {
  const submissionId = trimmed(body?.submissionId);
  if (!submissionId) return errorResponse(400, "INVALID_PARAMS", "缺少 submissionId");

  const submission = await loadSubmission(admin, submissionId);
  if (!submission) {
    return errorResponse(404, "SUBMISSION_NOT_FOUND", "变更包不存在");
  }
  if (submission.author_id !== user.id) {
    return errorResponse(403, "NOT_COLLABORATOR", "只能撤回自己的提交");
  }
  // 仅 pending 可撤：已结案包不能抹掉审合记录
  if (submission.status !== "pending") {
    return errorResponse(409, "SUBMISSION_NOT_PENDING", "该提交已被处理，无法撤回");
  }

  const { error } = await admin
    .from("tree_change_submissions")
    .update({ status: "withdrawn", resolved_at: new Date().toISOString() })
    .eq("id", submissionId)
    .eq("status", "pending");
  if (error) throw error;

  return jsonResponse({ success: true, status: "withdrawn" });
}

// ── resolve（owner 接受 / 拒绝；状态当场写，§11）───────────────

/**
 * 整包结案：直接把状态写到提交上。
 *
 * resolved_at 必须取**本次调用时刻**，即「接受动作」发生的时刻。
 * 不能取 push 成功之后——否则 resolved_at 恒大于 trees.updated_at，
 * 每个刚发布的包都会被「已发布」的推导永久判成待发布。
 */
async function markResolved(admin: any, submissionId: string, decision: string, note: any) {
  const nowIso = new Date().toISOString();
  const patch: any = {
    status: decision === "accept" ? "accepted" : "rejected",
    resolved_at: nowIso,
  };
  if (note !== undefined && note !== null) patch.resolve_note = note;

  const { error } = await admin
    .from("tree_change_submissions")
    .update(patch)
    .eq("id", submissionId)
    .eq("status", "pending");
  if (error) throw error;

  return patch;
}

/**
 * 同作者审合顺序：必须先结案更早的开放包（pending）。
 * 不同作者互不影响。accept / reject 都检，避免跳号拒绝打乱因果链。
 */
async function assertAuthorMergeOrder(admin: any, submission: any) {
  const { data, error } = await admin
    .from("tree_change_submissions")
    .select("id")
    .eq("tree_id", submission.tree_id)
    .eq("author_id", submission.author_id)
    .lt("created_at", submission.created_at)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) throw error;
  if ((data ?? []).length > 0) {
    return {
      error: errorResponse(
        409,
        "ORDER_LOCKED",
        "需先合并该协作者更早的提交",
      ),
    };
  }
  return { error: null };
}

async function handleResolveAll(admin: any, user: any, body: any) {
  const submissionId = trimmed(body?.submissionId);
  const decision = trimmed(body?.decision);

  if (!submissionId) return errorResponse(400, "INVALID_PARAMS", "缺少 submissionId");
  if (decision !== "accept" && decision !== "reject") {
    return errorResponse(400, "INVALID_PARAMS", "decision 只能是 accept 或 reject");
  }

  const submission = await loadSubmission(admin, submissionId);
  if (!submission) {
    return errorResponse(404, "SUBMISSION_NOT_FOUND", "变更包不存在");
  }
  const { role } = await resolveAccess(admin, submission.tree_id, user.id);
  if (role !== "owner") {
    return errorResponse(403, "NOT_TREE_OWNER", "仅族谱所有者可合并");
  }
  if (submission.status === "withdrawn") {
    return errorResponse(409, "SUBMISSION_NOT_PENDING", "该提交已撤回");
  }

  const { error: orderError } = await assertAuthorMergeOrder(admin, submission);
  if (orderError) return orderError;

  const items = await loadItems(admin, [submissionId]);
  if (!items.length) {
    return errorResponse(409, "ITEM_NOT_PENDING", "没有待处理的条目");
  }

  const note = typeof body?.note === "string" ? body.note.trim() : null;
  // 状态当场写：resolved_at = 本次接受 / 拒绝的时刻（§11.2）
  const result = await markResolved(admin, submissionId, decision, note);

  return jsonResponse({
    status: result.status,
    resolvedAt: result.resolved_at ?? null,
    total: items.length,
    items: items.map(shapeItem),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return errorResponse(405, "METHOD_NOT_ALLOWED", "仅支持 POST");
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    if (!supabaseUrl) {
      return errorResponse(500, "INTERNAL_ERROR", "Server misconfiguration");
    }
    const secretKey = requireDefaultKey("SUPABASE_SECRET_KEYS");
    const admin = createClient(supabaseUrl, secretKey);

    const rawText = await req.text();
    let body: any = {};
    try {
      body = rawText ? JSON.parse(rawText) : {};
    } catch {
      return errorResponse(400, "INVALID_PARAMS", "请求体无效");
    }

    const action = trimmed(body?.action);
    if (!action) return errorResponse(400, "INVALID_PARAMS", "缺少 action");

    const { user, error: authError } = await requireUser(req, supabaseUrl);
    if (authError) return authError;

    switch (action) {
      case "submit":
        return await handleSubmit(admin, user, body, rawText.length);
      case "list":
        return await handleList(admin, user, body);
      case "get":
        return await handleGet(admin, user, body);
      case "withdraw":
        return await handleWithdraw(admin, user, body);
      case "resolveAll":
        return await handleResolveAll(admin, user, body);
      default:
        return errorResponse(400, "INVALID_ACTION", `未知 action: ${action}`);
    }
  } catch (err) {
    return errorResponse(500, "INTERNAL_ERROR", err?.message ?? "Unknown error");
  }
});
