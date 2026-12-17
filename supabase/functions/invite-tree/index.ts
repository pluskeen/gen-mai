// @ts-nocheck
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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

function resolveOrigin(req: Request): string {
  const origin = req.headers.get("Origin");
  if (origin) return origin.replace(/\/$/, "");
  const referer = req.headers.get("Referer");
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      // ignore
    }
  }
  return "";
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

async function assertTreeOwner(admin: any, treeId: string, userId: string) {
  const { data: tree, error } = await admin
    .from("trees")
    .select("id, user_id, name")
    .eq("id", treeId)
    .maybeSingle();
  if (error) throw error;
  if (!tree) {
    return { tree: null, error: errorResponse(404, "TREE_NOT_FOUND", "族谱不存在") };
  }
  if (tree.user_id !== userId) {
    return {
      tree: null,
      error: errorResponse(403, "NOT_TREE_OWNER", "仅族谱所有者可执行此操作"),
    };
  }
  return { tree, error: null };
}

function inviteValidity(invite: { revoked_at?: string | null; expires_at?: string }) {
  if (invite.revoked_at) {
    return { valid: false, reason: "INVITE_REVOKED" as const };
  }
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    return { valid: false, reason: "INVITE_EXPIRED" as const };
  }
  return { valid: true, reason: null };
}

async function handleCreate(admin: any, user: any, body: any, req: Request) {
  const treeId = typeof body?.treeId === "string" ? body.treeId.trim() : "";
  if (!treeId) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 treeId");
  }

  const { tree, error } = await assertTreeOwner(admin, treeId, user.id);
  if (error) return error;

  const token = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

  const { error: insertErr } = await admin.from("tree_invites").insert({
    tree_id: treeId,
    token,
    // 协作只有「可编辑」一种角色
    role: "editor",
    created_by: user.id,
    expires_at: expiresAt,
  });
  if (insertErr) throw insertErr;

  const origin = resolveOrigin(req);
  const url = origin ? `${origin}/invite/${token}` : `/invite/${token}`;

  return jsonResponse({ token, url, role: "editor", expiresAt });
}

async function handlePreview(admin: any, body: any) {
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!token) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 token");
  }

  const { data: invite, error } = await admin
    .from("tree_invites")
    .select("token, role, expires_at, revoked_at, tree_id, created_by")
    .eq("token", token)
    .maybeSingle();
  if (error) throw error;
  if (!invite) {
    return jsonResponse({
      treeName: null,
      inviterName: null,
      role: null,
      valid: false,
      reason: "INVITE_NOT_FOUND",
    });
  }

  const { valid, reason } = inviteValidity(invite);
  const { data: tree } = await admin
    .from("trees")
    .select("name")
    .eq("id", invite.tree_id)
    .maybeSingle();

  // 邀请页展示完整邮箱，便于辨认邀请人账号
  const inviterName = invite.created_by
    ? await resolveUserEmail(admin, invite.created_by)
    : null;

  return jsonResponse({
    treeName: tree?.name ?? "未知族谱",
    inviterName: inviterName ?? "族谱所有者",
    role: invite.role,
    valid,
    ...(valid ? {} : { reason }),
  });
}

async function handleAccept(admin: any, user: any, body: any) {
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!token) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 token");
  }

  const { data: invite, error } = await admin
    .from("tree_invites")
    .select("id, token, role, expires_at, revoked_at, tree_id")
    .eq("token", token)
    .maybeSingle();
  if (error) throw error;
  if (!invite) {
    return errorResponse(404, "INVITE_NOT_FOUND", "邀请链接无效");
  }

  const { valid, reason } = inviteValidity(invite);
  if (!valid) {
    if (reason === "INVITE_REVOKED") {
      return errorResponse(410, "INVITE_REVOKED", "邀请已被撤销");
    }
    return errorResponse(410, "INVITE_EXPIRED", "邀请已过期");
  }

  const { data: tree, error: treeErr } = await admin
    .from("trees")
    .select("id, name, user_id")
    .eq("id", invite.tree_id)
    .maybeSingle();
  if (treeErr) throw treeErr;
  if (!tree) {
    return errorResponse(404, "TREE_NOT_FOUND", "族谱不存在");
  }
  if (tree.user_id === user.id) {
    return errorResponse(400, "ALREADY_OWNER", "你已是该族谱的所有者");
  }

  const { error: upsertErr } = await admin.from("tree_collaborators").upsert(
    {
      tree_id: tree.id,
      user_id: user.id,
      // 固定 editor：历史邀请也统一升级为可编辑
      role: "editor",
    },
    { onConflict: "tree_id,user_id" },
  );
  if (upsertErr) throw upsertErr;

  return jsonResponse({
    treeId: tree.id,
    treeName: tree.name,
    role: "editor",
  });
}

async function handleRevokeInvite(admin: any, user: any, body: any) {
  const inviteId = typeof body?.inviteId === "string" ? body.inviteId.trim() : "";
  if (!inviteId) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 inviteId");
  }

  const { data: invite, error } = await admin
    .from("tree_invites")
    .select("id, tree_id, revoked_at")
    .eq("id", inviteId)
    .maybeSingle();
  if (error) throw error;
  if (!invite) {
    return errorResponse(404, "INVITE_NOT_FOUND", "邀请不存在");
  }

  const { error: ownerErr } = await assertTreeOwner(admin, invite.tree_id, user.id);
  if (ownerErr) return ownerErr;

  if (!invite.revoked_at) {
    const { error: updErr } = await admin
      .from("tree_invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", inviteId);
    if (updErr) throw updErr;
  }

  return jsonResponse({ success: true });
}

async function handleRemoveCollaborator(admin: any, user: any, body: any) {
  const treeId = typeof body?.treeId === "string" ? body.treeId.trim() : "";
  const targetUserId = typeof body?.userId === "string" ? body.userId.trim() : "";
  if (!treeId || !targetUserId) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 treeId 或 userId");
  }

  const { error: ownerErr } = await assertTreeOwner(admin, treeId, user.id);
  if (ownerErr) return ownerErr;

  const { error: delErr } = await admin
    .from("tree_collaborators")
    .delete()
    .eq("tree_id", treeId)
    .eq("user_id", targetUserId);
  if (delErr) throw delErr;

  return jsonResponse({ success: true });
}

async function handleLeave(admin: any, user: any, body: any) {
  const treeId = typeof body?.treeId === "string" ? body.treeId.trim() : "";
  if (!treeId) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 treeId");
  }

  const { error: delErr } = await admin
    .from("tree_collaborators")
    .delete()
    .eq("tree_id", treeId)
    .eq("user_id", user.id);
  if (delErr) throw delErr;

  return jsonResponse({ success: true });
}

/** 协作者/所有者：查族谱创建者展示名（离开确认文案用） */
async function handleGetTreeOwner(admin: any, user: any, body: any) {
  const treeId = typeof body?.treeId === "string" ? body.treeId.trim() : "";
  if (!treeId) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 treeId");
  }

  const { data: tree, error: treeErr } = await admin
    .from("trees")
    .select("id, user_id, name")
    .eq("id", treeId)
    .maybeSingle();
  if (treeErr) throw treeErr;
  if (!tree) {
    return errorResponse(404, "TREE_NOT_FOUND", "族谱不存在");
  }

  const isOwner = tree.user_id === user.id;
  if (!isOwner) {
    const { data: collab, error: collabErr } = await admin
      .from("tree_collaborators")
      .select("user_id")
      .eq("tree_id", treeId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (collabErr) throw collabErr;
    if (!collab) {
      return errorResponse(403, "FORBIDDEN", "无权查看");
    }
  }

  // 协作信息 / 离开确认：展示完整邮箱
  const ownerEmail = await resolveUserEmail(admin, tree.user_id);
  return jsonResponse({
    ownerName: ownerEmail ?? "族谱所有者",
    ownerEmail: ownerEmail ?? null,
    treeName: tree.name ?? "未知族谱",
  });
}

async function handleListInvites(admin: any, user: any, body: any) {
  const treeId = typeof body?.treeId === "string" ? body.treeId.trim() : "";
  if (!treeId) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 treeId");
  }

  const { error: ownerErr } = await assertTreeOwner(admin, treeId, user.id);
  if (ownerErr) return ownerErr;

  const nowIso = new Date().toISOString();
  const { data, error } = await admin
    .from("tree_invites")
    .select("id, token, role, expires_at, created_at")
    .eq("tree_id", treeId)
    .is("revoked_at", null)
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: false });
  if (error) throw error;

  return jsonResponse({
    invites: (data ?? []).map((row: any) => ({
      id: row.id,
      token: row.token,
      role: row.role,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    })),
  });
}

async function resolveAuthUser(admin: any, userId: string) {
  try {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error) return null;
    return data?.user ?? null;
  } catch {
    return null;
  }
}

async function resolveUserEmail(admin: any, userId: string): Promise<string | null> {
  const user = await resolveAuthUser(admin, userId);
  return user?.email ?? null;
}

/** 昵称优先，否则邮箱 @ 前一段 */
async function resolveUserDisplayName(admin: any, userId: string): Promise<string | null> {
  const user = await resolveAuthUser(admin, userId);
  if (!user) return null;
  const nickname = typeof user.user_metadata?.nickname === "string"
    ? user.user_metadata.nickname.trim()
    : "";
  if (nickname) return nickname;
  const email = typeof user.email === "string" ? user.email : "";
  if (email.includes("@")) return email.split("@")[0];
  return email || null;
}

async function handleListCollaborators(admin: any, user: any, body: any) {
  const treeId = typeof body?.treeId === "string" ? body.treeId.trim() : "";
  if (!treeId) {
    return errorResponse(400, "INVALID_PARAMS", "缺少 treeId");
  }

  const { data: tree, error: treeErr } = await admin
    .from("trees")
    .select("id, user_id")
    .eq("id", treeId)
    .maybeSingle();
  if (treeErr) throw treeErr;
  if (!tree) {
    return errorResponse(404, "TREE_NOT_FOUND", "族谱不存在");
  }

  const isOwner = tree.user_id === user.id;
  if (!isOwner) {
    const { data: collab, error: collabErr } = await admin
      .from("tree_collaborators")
      .select("user_id")
      .eq("tree_id", treeId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (collabErr) throw collabErr;
    if (!collab) {
      return errorResponse(403, "FORBIDDEN", "无权查看协作者列表");
    }
  }

  const { data: rows, error } = await admin
    .from("tree_collaborators")
    .select("user_id, role, created_at")
    .eq("tree_id", treeId)
    .order("created_at", { ascending: true });
  if (error) throw error;

  const collaborators = [];
  for (const row of rows ?? []) {
    const email = await resolveUserEmail(admin, row.user_id);
    collaborators.push({
      userId: row.user_id,
      role: row.role,
      email: email ?? null,
    });
  }

  return jsonResponse({ collaborators });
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

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "INVALID_PARAMS", "请求体无效");
    }

    const action = typeof body?.action === "string" ? body.action : "";
    if (!action) {
      return errorResponse(400, "INVALID_PARAMS", "缺少 action");
    }

    // preview 可匿名
    if (action === "preview") {
      return await handlePreview(admin, body);
    }

    const { user, error: authError } = await requireUser(req, supabaseUrl);
    if (authError) return authError;

    switch (action) {
      case "create":
        return await handleCreate(admin, user, body, req);
      case "accept":
        return await handleAccept(admin, user, body);
      case "revokeInvite":
        return await handleRevokeInvite(admin, user, body);
      case "removeCollaborator":
        return await handleRemoveCollaborator(admin, user, body);
      case "leave":
        return await handleLeave(admin, user, body);
      case "getTreeOwner":
        return await handleGetTreeOwner(admin, user, body);
      case "listInvites":
        return await handleListInvites(admin, user, body);
      case "listCollaborators":
        return await handleListCollaborators(admin, user, body);
      default:
        return errorResponse(400, "INVALID_ACTION", `未知 action: ${action}`);
    }
  } catch (err) {
    return errorResponse(500, "INTERNAL_ERROR", err?.message ?? "Unknown error");
  }
});
