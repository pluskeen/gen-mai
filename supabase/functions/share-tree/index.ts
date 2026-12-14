// @ts-nocheck
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function requireSecretKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (!raw) throw new Error('Missing SUPABASE_SECRET_KEYS');
  const key = JSON.parse(raw)?.default;
  if (typeof key !== "string" || !key) {
    throw new Error('SUPABASE_SECRET_KEYS has no "default" entry');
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

async function parseToken(req: Request) {
  const url = new URL(req.url);
  const queryToken = url.searchParams.get("token");
  if (queryToken) return queryToken;
  return null;
}

async function parsePassword(req: Request) {
  // 仅接受 POST body，避免密码进入 URL / 代理日志 / Referer
  if (req.method !== "POST") return null;
  try {
    const body = await req.json();
    if (typeof body?.password === "string") {
      return body.password;
    }
  } catch {
    // ignore body parse failures
  }
  return null;
}

async function sha256Hex(input: string) {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeHiddenFields(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v) => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean);
}

function buildBirthDateRankMap(memberRows: any[]) {
  const sorted = memberRows
    .filter((m) => m.birth_date)
    .sort((a, b) => String(b.birth_date).localeCompare(String(a.birth_date)));

  const rankMap = new Map<string, number>();
  const total = sorted.length;
  sorted.forEach((m, index) => {
    rankMap.set(m.id, total - index);
  });
  return rankMap;
}

function toShareMember(row: any, hiddenFields: string[], birthRankMap: Map<string, number>) {
  const hideBirth = hiddenFields.includes("birthDate");
  const hideDeath = hiddenFields.includes("deathDate");
  const hideAvatar = hiddenFields.includes("avatar");
  const hidePhones = hiddenFields.includes("phones");
  const hideNotes = hiddenFields.includes("notes");

  return {
    id: row.id,
    name: row.name ?? "",
    gender: row.gender ?? "",
    birthDate: hideBirth ? (birthRankMap.get(row.id) ?? null) : (row.birth_date ?? null),
    deathDate: hideDeath ? "" : (row.death_date ?? null),
    birthDateLunar: hideBirth ? null : (row.birth_date_lunar ?? null),
    deathDateLunar: hideDeath ? null : (row.death_date_lunar ?? null),
    isDeceased: row.is_deceased ?? false,
    avatar: hideAvatar ? "" : (row.avatar ?? ""),
    phones: hidePhones ? [] : (row.phones ?? [""]),
    notes: hideNotes ? "" : (row.notes ?? ""),
    isSpouseMember: row.is_spouse_member ?? false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toShareRelationship(row: any) {
  const attrs = row.attrs && typeof row.attrs === "object" ? { ...row.attrs } : {};
  return {
    id: row.id,
    memberId: row.member_id,
    relatedId: row.related_id,
    relationType: row.relation_type,
    attrs,
    createdAt: row.created_at,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return errorResponse(405, "METHOD_NOT_ALLOWED", "仅支持 GET / POST");
  }

  try {
    const token = await parseToken(req);
    if (!token) {
      return errorResponse(400, "MISSING_TOKEN", "缺少 token 参数");
    }
    const password = await parsePassword(req);

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    if (!supabaseUrl) {
      return errorResponse(500, "INTERNAL_ERROR", "Server misconfiguration");
    }
    const supabaseAdmin = createClient(supabaseUrl, requireSecretKey());

    // 分享配置与树元数据分表存放：前者含 token / 密码哈希，仅此函数（service_role）可读
    const { data: shareRow, error: shareErr } = await supabaseAdmin
      .from("tree_share_settings")
      .select("tree_id, expires_at, hidden_fields, password_hash, failed_attempts, blocked_until, access_count")
      .eq("token", token)
      .maybeSingle();

    if (shareErr) throw shareErr;
    if (!shareRow) {
      return errorResponse(404, "SHARE_NOT_FOUND", "分享链接无效或已被撤销");
    }

    const { data: tree, error: treeErr } = await supabaseAdmin
      .from("trees")
      .select("id, name, title_aliases, date_calendar, marriage_policy")
      .eq("id", shareRow.tree_id)
      .maybeSingle();

    if (treeErr) throw treeErr;
    if (!tree) {
      return errorResponse(404, "SHARE_NOT_FOUND", "分享链接无效或已被撤销");
    }

    if (shareRow.expires_at && new Date(shareRow.expires_at) < new Date()) {
      return errorResponse(410, "SHARE_EXPIRED", "分享链接已过期");
    }

    if (shareRow.blocked_until && new Date(shareRow.blocked_until) > new Date()) {
      return errorResponse(429, "SHARE_PASSWORD_BLOCKED", "密码错误次数过多，请稍后重试");
    }

    if (shareRow.password_hash) {
      if (!password) {
        return errorResponse(401, "SHARE_PASSWORD_REQUIRED", "该分享链接需要访问密码");
      }

      const inputHash = await sha256Hex(password);
      if (inputHash !== shareRow.password_hash) {
        const nextFailCount = (shareRow.failed_attempts ?? 0) + 1;
        const shouldBlock = nextFailCount >= 5;
        const blockUntil = shouldBlock ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;

        await supabaseAdmin
          .from("tree_share_settings")
          .update({
            failed_attempts: shouldBlock ? 0 : nextFailCount,
            blocked_until: blockUntil,
          })
          .eq("tree_id", tree.id);

        if (shouldBlock) {
          return errorResponse(429, "SHARE_PASSWORD_BLOCKED", "密码错误次数过多，请 5 分钟后重试");
        }
        return errorResponse(401, "SHARE_PASSWORD_INVALID", "访问密码错误");
      }

      await supabaseAdmin
        .from("tree_share_settings")
        .update({
          failed_attempts: 0,
          blocked_until: null,
        })
        .eq("tree_id", tree.id);
    }

    await supabaseAdmin
      .from("tree_share_settings")
      .update({
        access_count: (shareRow.access_count ?? 0) + 1,
        last_accessed_at: new Date().toISOString(),
      })
      .eq("tree_id", tree.id);

    const hiddenFields = normalizeHiddenFields(shareRow.hidden_fields);

    const [membersRes, relationshipsRes] = await Promise.all([
      supabaseAdmin
        .from("members")
        .select("id, name, gender, birth_date, death_date, birth_date_lunar, death_date_lunar, is_deceased, avatar, phones, notes, is_spouse_member, created_at, updated_at")
        .eq("tree_id", tree.id),
      supabaseAdmin
        .from("relationships")
        .select("id, member_id, related_id, relation_type, attrs, created_at")
        .eq("tree_id", tree.id),
    ]);

    if (membersRes.error) throw membersRes.error;
    if (relationshipsRes.error) throw relationshipsRes.error;

    const memberRows = membersRes.data ?? [];
    const birthRankMap = hiddenFields.includes("birthDate")
      ? buildBirthDateRankMap(memberRows)
      : new Map<string, number>();

    return jsonResponse({
      name: tree.name,
      titleAliases:
        tree.title_aliases && typeof tree.title_aliases === "object" && !Array.isArray(tree.title_aliases)
          ? tree.title_aliases
          : {},
      dateCalendar: tree.date_calendar === "lunar" ? "lunar" : "solar",
      marriagePolicy: tree.marriage_policy === "monogamy" ? "monogamy" : "plural",
      hiddenFields,
      members: memberRows.map((row) => toShareMember(row, hiddenFields, birthRankMap)),
      relationships: (relationshipsRes.data ?? []).map((row) => toShareRelationship(row)),
    });
  } catch (err) {
    return errorResponse(500, "INTERNAL_ERROR", err?.message ?? "Unknown error");
  }
});
