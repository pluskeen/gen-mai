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
 *   resolveItem owner   记账单条接受 / 拒绝（接受必须带 appliedUpdatedAt）
 *   resolveAll  owner   记账整包 pending 条目
 *
 * 为什么 accept 要带 appliedUpdatedAt：
 *   应用发生在 owner 本机，必须 push 成功后才算接受。客户端顺序是
 *   应用 → push_tree 成功（拿到新 updated_at）→ resolveItem(appliedUpdatedAt)。
 *   服务端校验 trees.updated_at == appliedUpdatedAt，从根上杜绝
 *   「列表显示已接受、云端其实没变」。
 *
 * 错误码（前端按码给文案，不要匹配 message）：
 *   INVALID_PARAMS / UNAUTHORIZED / TREE_NOT_FOUND / NOT_COLLABORATOR
 *   NOT_TREE_OWNER / BASE_STALE / NOT_PUBLISHED / SUBMISSION_NOT_FOUND
 *   SUBMISSION_NOT_PENDING / ITEM_NOT_FOUND / ITEM_NOT_PENDING / DEPENDENCY_REJECTED
 *   ORDER_LOCKED  同作者还有更早的开放包未结案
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
  "partial",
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
      "id, submission_id, sort_index, kind, target_member_id, target_relation_id, before, after, status, resolve_note, resolved_at",
    )
    .in("submission_id", submissionIds)
    .order("sort_index", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

async function resolveUserDisplayName(admin: any, userId: string): Promise<string | null> {
  try {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error) return null;
    const user = data?.user;
    if (!user) return null;
    const nickname =
      typeof user.user_metadata?.nickname === "string"
        ? user.user_metadata.nickname.trim()
        : "";
    if (nickname) return nickname;
    const email = typeof user.email === "string" ? user.email : "";
    if (email.includes("@")) return email.split("@")[0];
    return email || null;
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
    status: row.status,
    resolveNote: row.resolve_note ?? null,
    resolvedAt: row.resolved_at ?? null,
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
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? null,
    counts: {
      total: items.length,
      pending: items.filter((it) => it.status === "pending").length,
      accepted: items.filter((it) => it.status === "accepted").length,
      rejected: items.filter((it) => it.status === "rejected").length,
      conflict: items.filter((it) => it.status === "conflict").length,
    },
    items: items.map(shapeItem),
  };
}

/** submission.status 由 items 派生，不单独维护（文档 §5.1） */
function deriveSubmissionStatus(items: any[]) {
  if (!items.length) return "pending";
  const pending = items.filter((it) => it.status === "pending").length;
  const conflict = items.filter((it) => it.status === "conflict").length;
  const accepted = items.filter((it) => it.status === "accepted").length;

  if (pending === items.length) return "pending";
  if (pending > 0 || conflict > 0) return "partial";
  return accepted > 0 ? "accepted" : "rejected";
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
    .select("id, submission_id, sort_index, kind, target_member_id, target_relation_id, before, after, status, resolve_note, resolved_at");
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
  // 仅 pending 可撤：partial 之后已有条目被处理，撤回会抹掉审合记录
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

// ── resolve（owner 记账；应用在客户端，push 成功后才记账）─────

async function markResolved(admin: any, submissionId: string, updates: any[]) {
  const nowIso = new Date().toISOString();
  for (const u of updates) {
    const patch: any = { status: u.status, resolved_at: nowIso };
    if (u.note !== undefined) patch.resolve_note = u.note;
    const { error } = await admin
      .from("tree_change_items")
      .update(patch)
      .eq("id", u.id)
      .in("status", ["pending", "conflict"]);
    if (error) throw error;
  }

  const items = await loadItems(admin, [submissionId]);
  const nextStatus = deriveSubmissionStatus(items);
  const settled = nextStatus === "accepted" || nextStatus === "rejected";
  const { error: subErr } = await admin
    .from("tree_change_submissions")
    .update({
      status: nextStatus,
      resolved_at: settled ? nowIso : null,
    })
    .eq("id", submissionId)
    .in("status", ["pending", "partial"]);
  if (subErr) throw subErr;

  return { status: nextStatus, items };
}

/**
 * 接受的门槛：正式云端必须确实已被 owner 发布到 appliedUpdatedAt。
 * 这挡住「标记已接受但 push 其实失败」的假成功。
 *
 * 只比较 `tree.updated_at === appliedUpdatedAt` 是不够的：owner 接受时只写本机，
 * 云端仍停在旧版本，此时拿当前时间戳来记账两边恰好相等，检查形同虚设
 * （实测可以完全不发布就连环把条目标成 accepted）。
 *
 * 所以再加一条：云端版本必须已经越过协作者的提交基线。
 * push_tree 每次都会把 updated_at 严格推进（GREATEST + 1 microsecond），
 * 因此「越过基线」等价于「真的发布过」。
 * 两个判断都用字符串：Postgres 时间戳是微秒精度，一旦经过 Date 就会被截断。
 */
async function assertPublished(admin: any, treeId: string, appliedUpdatedAt: string) {
  const tree = await loadTree(admin, treeId);
  if (!tree) return { error: errorResponse(404, "TREE_NOT_FOUND", "族谱不存在") };
  if (tree.updated_at !== appliedUpdatedAt) {
    return {
      error: errorResponse(
        409,
        "NOT_PUBLISHED",
        "云端版本与提交的不一致，请先同步再接受",
      ),
    };
  }
  return { error: null };
}

/**
 * 同作者审合顺序：必须先结案更早的开放包（pending / partial）。
 * 不同作者互不影响。accept / reject 都检，避免跳号拒绝打乱因果链。
 */
async function assertAuthorMergeOrder(admin: any, submission: any) {
  const { data, error } = await admin
    .from("tree_change_submissions")
    .select("id")
    .eq("tree_id", submission.tree_id)
    .eq("author_id", submission.author_id)
    .lt("created_at", submission.created_at)
    .in("status", ["pending", "partial"])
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

/**
 * 云端是否已经越过该包的提交基线（= 真的发布过内容）。
 *
 * 用内容指纹判断，而不是时间戳：
 *   push_tree 现已幂等（内容未变不推进 updated_at），但历史数据或未升级的
 *   客户端仍可能留下「时间戳变了但内容没变」的痕迹。指纹只在内容真的
 *   改变时才变，是「确实发布过」的硬证据。
 *
 * 任一侧缺少指纹时回退到时间戳比较，保持向后兼容。
 */
async function hasPublishedPastBase(admin: any, submission: any) {
  const tree = await loadTree(admin, submission.tree_id);
  if (!tree) return false;
  const baseHash = submission.based_on_hash;
  if (baseHash && tree.content_hash) return tree.content_hash !== baseHash;
  return tree.updated_at !== submission.based_on_updated_at;
}

async function handleResolveItem(admin: any, user: any, body: any) {
  const submissionId = trimmed(body?.submissionId);
  const itemId = trimmed(body?.itemId);
  const decision = trimmed(body?.decision);
  const appliedUpdatedAt = trimmed(body?.appliedUpdatedAt);

  if (!submissionId || !itemId) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 submissionId 或 itemId");
  }
  if (decision !== "accept" && decision !== "reject") {
    return errorResponse(400, "INVALID_PARAMS", "decision 只能是 accept 或 reject");
  }
  if (decision === "accept" && !appliedUpdatedAt) {
    return errorResponse(
      400,
      "INVALID_PARAMS",
      "接受变更必须先发布到云端并带上 appliedUpdatedAt",
    );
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

  const { data: item, error: itemErr } = await admin
    .from("tree_change_items")
    .select("id, kind, status, target_member_id")
    .eq("id", itemId)
    .eq("submission_id", submissionId)
    .maybeSingle();
  if (itemErr) throw itemErr;
  if (!item) return errorResponse(404, "ITEM_NOT_FOUND", "条目不存在");
  if (item.status !== "pending" && item.status !== "conflict") {
    return errorResponse(409, "ITEM_NOT_PENDING", "该条目已处理");
  }

  if (decision === "accept") {
    const { error } = await assertPublished(admin, submission.tree_id, appliedUpdatedAt);
    if (error) return error;
    // 云端还停在协作者的基线上 = owner 从未发布过，就不能记账
    if (!(await hasPublishedPastBase(admin, submission))) {
      return errorResponse(409, "NOT_PUBLISHED", "云端版本未变化，请先发布本机改动再接受");
    }
  }

  // 接受删除成员时：同包内该成员的关系改动若已被拒绝，应用后必然 GT001
  if (decision === "accept" && item.kind === "member_delete" && item.target_member_id !== null) {
    const siblings = await loadItems(admin, [submissionId]);
    const blocked = siblings.some((it) => {
      if (it.id === item.id || it.status !== "rejected") return false;
      if (!["relation_delete", "relation_update", "relation_add"].includes(it.kind)) {
        return false;
      }
      const endpoints = [
        it.target_member_id,
        it.after?.memberId,
        it.after?.relatedId,
      ].map(toMemberId);
      return endpoints.includes(item.target_member_id);
    });
    if (blocked) {
      return errorResponse(
        409,
        "DEPENDENCY_REJECTED",
        "该成员的相关关系已被拒绝，请先处理依赖条目",
      );
    }
  }

  const note = typeof body?.note === "string" ? body.note.trim() : null;
  const result = await markResolved(admin, submissionId, [
    { id: itemId, status: decision === "accept" ? "accepted" : "rejected", note },
  ]);

  return jsonResponse({
    status: result.status,
    items: result.items.map(shapeItem),
  });
}

async function handleResolveAll(admin: any, user: any, body: any) {
  const submissionId = trimmed(body?.submissionId);
  const decision = trimmed(body?.decision);
  const appliedUpdatedAt = trimmed(body?.appliedUpdatedAt);

  if (!submissionId) return errorResponse(400, "INVALID_PARAMS", "缺少 submissionId");
  if (decision !== "accept" && decision !== "reject") {
    return errorResponse(400, "INVALID_PARAMS", "decision 只能是 accept 或 reject");
  }
  if (decision === "accept" && !appliedUpdatedAt) {
    return errorResponse(
      400,
      "INVALID_PARAMS",
      "接受变更必须先发布到云端并带上 appliedUpdatedAt",
    );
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
  const targets = items.filter((it) => it.status === "pending" || it.status === "conflict");
  if (!targets.length) {
    return errorResponse(409, "ITEM_NOT_PENDING", "没有待处理的条目");
  }

  if (decision === "accept") {
    const { error } = await assertPublished(admin, submission.tree_id, appliedUpdatedAt);
    if (error) return error;
    // 整包接受同样要求「真的发布过」，否则会绕开单条检查
    if (!(await hasPublishedPastBase(admin, submission))) {
      return errorResponse(409, "NOT_PUBLISHED", "云端版本未变化，请先发布本机改动再接受");
    }
  }

  const note = typeof body?.note === "string" ? body.note.trim() : null;
  const result = await markResolved(
    admin,
    submissionId,
    targets.map((it) => ({
      id: it.id,
      status: decision === "accept" ? "accepted" : "rejected",
      note,
    })),
  );

  return jsonResponse({
    status: result.status,
    items: result.items.map(shapeItem),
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
      case "resolveItem":
        return await handleResolveItem(admin, user, body);
      case "resolveAll":
        return await handleResolveAll(admin, user, body);
      default:
        return errorResponse(400, "INVALID_ACTION", `未知 action: ${action}`);
    }
  } catch (err) {
    return errorResponse(500, "INTERNAL_ERROR", err?.message ?? "Unknown error");
  }
});
