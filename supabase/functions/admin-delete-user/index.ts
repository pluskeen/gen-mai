// @ts-nocheck
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPERATION_TYPE = "delete_user_account";
const MAX_REQUEST_SKEW_SEC = 120;

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isUuid(value: string) {
  return UUID_RE.test(value);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "SERVER_CONFIG_MISSING" }, 500);
  }

  let logId: number | null = null;
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonResponse({ error: "UNAUTHORIZED" }, 401);
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "INVALID_JSON" }, 400);
    }

    const targetUserId = String(body?.targetUserId ?? "").trim();
    const reason = String(body?.reason ?? "").trim();
    const ticketId = String(body?.ticketId ?? "").trim();
    const requestId = String(body?.requestId ?? "").trim();
    const requestTimestamp = Number(body?.requestTimestamp);

    if (!isUuid(targetUserId) || !isUuid(requestId)) {
      return jsonResponse({ error: "INVALID_TARGET_OR_REQUEST_ID" }, 400);
    }
    if (!reason || reason.length > 500) {
      return jsonResponse({ error: "INVALID_REASON" }, 400);
    }
    if (!ticketId || ticketId.length > 120) {
      return jsonResponse({ error: "INVALID_TICKET_ID" }, 400);
    }
    if (!Number.isFinite(requestTimestamp)) {
      return jsonResponse({ error: "INVALID_TIMESTAMP" }, 400);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - requestTimestamp) > MAX_REQUEST_SKEW_SEC) {
      return jsonResponse({ error: "REQUEST_EXPIRED" }, 401);
    }

    const supabaseUser = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user: callerUser },
      error: callerErr,
    } = await supabaseUser.auth.getUser();

    if (callerErr || !callerUser) {
      return jsonResponse({ error: "INVALID_TOKEN" }, 401);
    }

    const { data: adminRow, error: adminRowErr } = await supabaseAdmin
      .from("admin_accounts")
      .select("user_id, role, is_active")
      .eq("user_id", callerUser.id)
      .eq("is_active", true)
      .maybeSingle();

    if (adminRowErr) throw adminRowErr;
    if (!adminRow) {
      return jsonResponse({ error: "FORBIDDEN_ADMIN_ONLY" }, 403);
    }

    if (callerUser.id === targetUserId) {
      return jsonResponse({ error: "FORBIDDEN_SELF_DELETE" }, 403);
    }

    const { data: targetAdminRow, error: targetAdminErr } = await supabaseAdmin
      .from("admin_accounts")
      .select("user_id, role")
      .eq("user_id", targetUserId)
      .eq("is_active", true)
      .maybeSingle();

    if (targetAdminErr) throw targetAdminErr;
    if (targetAdminRow && adminRow.role !== "super_admin") {
      return jsonResponse({ error: "FORBIDDEN_TARGET_IS_ADMIN" }, 403);
    }
    if (targetAdminRow?.role === "super_admin") {
      return jsonResponse({ error: "FORBIDDEN_TARGET_IS_SUPER_ADMIN" }, 403);
    }

    const requestPayload = {
      targetUserId,
      reason,
      ticketId,
      requestTimestamp,
      operationType: OPERATION_TYPE,
    };

    const { data: logRow, error: logInsertErr } = await supabaseAdmin
      .from("admin_operation_logs")
      .insert({
        request_id: requestId,
        operator_user_id: callerUser.id,
        operation_type: OPERATION_TYPE,
        target_user_id: targetUserId,
        target_resource_type: "user",
        target_resource_id: targetUserId,
        reason,
        ticket_id: ticketId,
        request_payload: requestPayload,
        status: "pending",
      })
      .select("id")
      .single();

    if (logInsertErr) {
      if (logInsertErr.code === "23505") {
        return jsonResponse({ error: "DUPLICATE_REQUEST" }, 409);
      }
      throw logInsertErr;
    }

    logId = logRow.id;

    const { data: targetUserData, error: targetUserErr } =
      await supabaseAdmin.auth.admin.getUserById(targetUserId);

    if (targetUserErr || !targetUserData?.user) {
      await supabaseAdmin
        .from("admin_operation_logs")
        .update({
          status: "rejected",
          error_code: "TARGET_USER_NOT_FOUND",
          error_message: "target user not found",
          finished_at: new Date().toISOString(),
        })
        .eq("id", logId);
      return jsonResponse({ error: "TARGET_USER_NOT_FOUND" }, 404);
    }

    const { count: treeCount, error: countErr } = await supabaseAdmin
      .from("trees")
      .select("id", { count: "exact", head: true })
      .eq("user_id", targetUserId);

    if (countErr) throw countErr;

    const { error: deleteTreesErr } = await supabaseAdmin
      .from("trees")
      .delete()
      .eq("user_id", targetUserId);

    if (deleteTreesErr) throw deleteTreesErr;

    const { error: deleteUserErr } = await supabaseAdmin.auth.admin.deleteUser(targetUserId);
    if (deleteUserErr) throw deleteUserErr;

    await supabaseAdmin
      .from("admin_operation_logs")
      .update({
        status: "success",
        finished_at: new Date().toISOString(),
        error_message: null,
      })
      .eq("id", logId);

    return jsonResponse({
      success: true,
      operationType: OPERATION_TYPE,
      requestId,
      targetUserId,
      deletedTreesCount: treeCount ?? 0,
    });
  } catch (err) {
    if (logId !== null) {
      await supabaseAdmin
        .from("admin_operation_logs")
        .update({
          status: "failed",
          error_code: "ADMIN_DELETE_FAILED",
          error_message: String(err?.message ?? err),
          finished_at: new Date().toISOString(),
        })
        .eq("id", logId);
    }

    return jsonResponse(
      { error: "ADMIN_DELETE_FAILED", message: String(err?.message ?? err) },
      500,
    );
  }
});
