/**
 * syncService.js
 * 负责本地 treeStore 数据与 Supabase 云端的双向同步。
 *
 * 命名约定：本地 camelCase ↔ DB snake_case
 *
 * 同步流程（push）：
 *   1. upsert tree 行
 *   2. upsert 全部 members
 *   3. 删除云端多余 members（本地已不存在的）
 *   4. upsert 全部 relationships
 *   5. 删除云端多余 relationships
 *
 * 同步流程（pull）：
 *   拉取 tree / members / relationships，转换为本地格式返回
 */

import { normalizeMarriagePolicy } from '../config/relationTypes'
import { supabase } from './supabaseClient'

// ── 本地 → DB 行 ────────────────────────────────────────────

function memberToRow(m, treeId, userId) {
  return {
    id:          m.id,
    tree_id:     treeId,
    user_id:     userId,
    name:        m.name        ?? null,
    gender:      m.gender      ?? null,
    birth_date:  m.birthDate   ?? null,
    death_date:  m.deathDate   ?? null,
    birth_date_lunar:     m.birthDateLunar     ?? null,
    death_date_lunar:     m.deathDateLunar     ?? null,
    is_deceased:           m.isDeceased         ?? false,
    avatar:               m.avatar             ?? null,
    phones:               m.phones             ?? [],
    notes:                m.notes              ?? null,
    is_spouse_member:     m.isSpouseMember     ?? false,
    biological_child_ids: m.biologicalChildIds ?? [],
    created_at:           m.createdAt,
    updated_at:           m.updatedAt,
  }
}

function rowToMember(row) {
  return {
    id:          row.id,
    name:        row.name        ?? '',
    gender:      row.gender      ?? '',
    birthDate:   row.birth_date  ?? null,
    deathDate:   row.death_date  ?? null,
    birthDateLunar:      row.birth_date_lunar      ?? null,
    deathDateLunar:      row.death_date_lunar      ?? null,
    isDeceased:          row.is_deceased           ?? false,
    avatar:              row.avatar                ?? '',
    phones:              row.phones                ?? [''],
    notes:               row.notes                 ?? '',
    isSpouseMember:      row.is_spouse_member      ?? false,
    biologicalChildIds:  row.biological_child_ids  ?? [],
    createdAt:           row.created_at,
    updatedAt:           row.updated_at,
  }
}

function normalizeDateCalendar(value) {
  return value === 'lunar' ? 'lunar' : 'solar'
}

function relToRow(r, treeId, userId) {
  return {
    id:            r.id,
    tree_id:       treeId,
    user_id:       userId,
    member_id:     r.memberId,
    related_id:    r.relatedId,
    relation_type: r.relationType,
    attrs:         r.attrs ?? {},
    created_at:    r.createdAt,
  }
}

function rowToRel(row) {
  return {
    id:           row.id,
    memberId:     row.member_id,
    relatedId:    row.related_id,
    relationType: row.relation_type,
    attrs:        row.attrs ?? {},
    createdAt:    row.created_at,
  }
}

// ── 推送（本地 → 云端）──────────────────────────────────────

/** 推送遇到乐观锁冲突时抛出：expectedCloudTs 传入后，云端 trees.updated_at 在检测后已被其他设备改写 */
export class SyncConflictError extends Error {
  constructor() {
    super('云端数据已更新，需要先处理冲突')
    this.code = 'SYNC_CONFLICT'
  }
}

/**
 * 将单个族谱的所有数据推送到 Supabase。
 * @param {string} treeId - 族谱 ID（与本地 treeListStore 一致）
 * @param {string} userId - auth.uid()
 * @param {string} treeName - 族谱名称
 * @param {{ members: any[], relationships: any[], kinshipMode: string, dateCalendar?: string, marriagePolicy?: string }} familyData
 * @param {string|null} expectedCloudTs - 乐观锁基准：仅当云端 trees.updated_at 仍等于此值才允许推送；
 *   传 null 表示跳过检测（强制推送，或本地从未同步过此族谱）。
 * @returns {{ updatedAt: string }} 本次写入云端的 updated_at，供调用方记录为新的本地基准时间戳
 */
export async function pushTree(treeId, userId, treeName, familyData, expectedCloudTs = null) {
  const { members, relationships } = familyData
  const dateCalendar = normalizeDateCalendar(familyData.dateCalendar)
  const marriagePolicy = normalizeMarriagePolicy(familyData.marriagePolicy)
  const updatedAt = new Date().toISOString()

  // 1. 更新/创建 tree 元数据。expectedCloudTs 存在时用条件更新做原子乐观锁校验，
  //    避免"先读云端时间戳、再异步推送"两步之间出现竞态窗口（TOCTOU）：
  //    UPDATE ... WHERE updated_at = expectedCloudTs 由数据库单条语句原子执行，
  //    若期间已被其他设备推送过，影响行数为 0，直接判定为冲突并中止，不再继续覆盖 members/relationships。
  let savedUpdatedAt = updatedAt
  if (expectedCloudTs) {
    const { data, error } = await supabase.from('trees')
      .update({
        user_id:       userId,
        name:          treeName,
        kinship_mode:    familyData.kinshipMode ?? 'default',
        date_calendar:   dateCalendar,
        marriage_policy: marriagePolicy,
        updated_at:      updatedAt,
      })
      .eq('id', treeId)
      .eq('updated_at', expectedCloudTs)
      .select('id, updated_at')
    if (error) throw error
    if (!data || data.length === 0) throw new SyncConflictError()
    savedUpdatedAt = data[0].updated_at ?? updatedAt
  } else {
    const { data, error: treeErr } = await supabase.from('trees').upsert({
      id:            treeId,
      user_id:       userId,
      name:          treeName,
      kinship_mode:    familyData.kinshipMode ?? 'default',
      date_calendar:   dateCalendar,
      marriage_policy: marriagePolicy,
      updated_at:      updatedAt,
    }).select('id, updated_at')
    if (treeErr) throw treeErr
    if (data?.[0]?.updated_at) savedUpdatedAt = data[0].updated_at
  }

  // 2. upsert members（空表也 OK）
  if (members.length > 0) {
    const { error } = await supabase.from('members')
      .upsert(members.map(m => memberToRow(m, treeId, userId)))
    if (error) throw error
  }

  // 3. 删除云端多余 members
  const { data: cloudMembers } = await supabase
    .from('members').select('id').eq('tree_id', treeId)
  if (cloudMembers?.length) {
    const localIds = new Set(members.map(m => m.id))
    const toDelete = cloudMembers.filter(r => !localIds.has(r.id)).map(r => r.id)
    if (toDelete.length) {
      const { error } = await supabase.from('members').delete().in('id', toDelete)
      if (error) throw error
    }
  }

  // 4. upsert relationships（过滤掉引用不存在成员的孤立关系）
  const memberIdSet = new Set(members.map(m => m.id))
  const validRelationships = relationships.filter(
    r => memberIdSet.has(r.memberId) && memberIdSet.has(r.relatedId)
  )
  if (validRelationships.length > 0) {
    const { error } = await supabase.from('relationships')
      .upsert(validRelationships.map(r => relToRow(r, treeId, userId)))
    if (error) throw error
  }

  // 5. 删除云端多余 relationships（包括本地已无效的孤立关系）
  const { data: cloudRels } = await supabase
    .from('relationships').select('id').eq('tree_id', treeId)
  if (cloudRels?.length) {
    const localIds = new Set(validRelationships.map(r => r.id))
    const toDelete = cloudRels.filter(r => !localIds.has(r.id)).map(r => r.id)
    if (toDelete.length) {
      const { error } = await supabase.from('relationships').delete().in('id', toDelete)
      if (error) throw error
    }
  }

  return { updatedAt: savedUpdatedAt }
}

// ── 拉取（云端 → 本地）──────────────────────────────────────

/**
 * 从 Supabase 拉取族谱数据，返回本地格式。
 * @returns {{ name: string, kinshipMode: string, dateCalendar: string, marriagePolicy: string, members: any[], relationships: any[], updatedAt: string }}
 */
export async function pullTree(treeId) {
  const [treeRes, membersRes, relsRes] = await Promise.all([
    supabase.from('trees').select('*').eq('id', treeId).single(),
    supabase.from('members').select('*').eq('tree_id', treeId),
    supabase.from('relationships').select('*').eq('tree_id', treeId),
  ])

  if (treeRes.error) throw treeRes.error

  return {
    name:          treeRes.data.name,
    kinshipMode:   treeRes.data.kinship_mode ?? 'default',
    dateCalendar:  normalizeDateCalendar(treeRes.data.date_calendar),
    marriagePolicy: normalizeMarriagePolicy(treeRes.data.marriage_policy),
    updatedAt:     treeRes.data.updated_at,
    members:       (membersRes.data ?? []).map(rowToMember),
    relationships: (relsRes.data  ?? []).map(rowToRel),
  }
}

// ── 获取用户所有云端族谱列表 ──────────────────────────────────

/**
 * @returns {{ id, name, created_at, updated_at, date_calendar, marriage_policy }[]}
 */
export async function fetchCloudTrees(userId) {
  const { data, error } = await supabase
    .from('trees')
    .select('id, name, created_at, updated_at, date_calendar, marriage_policy')
    .eq('user_id', userId)
    .order('created_at')
  if (error) throw error
  return data ?? []
}

/**
 * 仅更新族谱元数据（名称 / 日期偏好 / 婚姻制度），不触碰 members / relationships。
 * 用于设置弹框保存，避免用可能不完整的本地成员数据整树覆盖云端。
 * @returns {{ updatedAt: string }}
 */
export async function updateTreeMeta(treeId, { name, dateCalendar, marriagePolicy }) {
  const updatedAt = new Date().toISOString()
  const patch = { updated_at: updatedAt }
  if (typeof name === 'string' && name.trim()) patch.name = name.trim()
  if (dateCalendar === 'lunar' || dateCalendar === 'solar') {
    patch.date_calendar = dateCalendar
  }
  if (marriagePolicy) patch.marriage_policy = normalizeMarriagePolicy(marriagePolicy)
  const { data, error } = await supabase
    .from('trees')
    .update(patch)
    .eq('id', treeId)
    .select('id, updated_at')
  if (error) throw error
  if (!data?.length) {
    throw new Error('族谱尚未同步到云端，请先同步后再改设置')
  }
  return { updatedAt: data[0].updated_at ?? updatedAt }
}

// ── 删除云端族谱 ─────────────────────────────────────────────

export async function deleteCloudTree(treeId) {
  const { error } = await supabase.from('trees').delete().eq('id', treeId)
  if (error) throw error
}

// ── 冲突检测辅助 ───────────────────────────────────────────────

/** 获取云端 trees.updated_at（用于冲突检测） */
export async function getCloudUpdatedAt(treeId) {
  const { data, error } = await supabase
    .from('trees')
    .select('updated_at')
    .eq('id', treeId)
    .single()
  if (error) return null
  return data?.updated_at ?? null
}

/** 读取本地记录的上次云端时间戳 */
export function getLocalCloudTs(treeId) {
  return localStorage.getItem(`zu_pu_cloud_ts_${treeId}`) ?? null
}

/** 将云端时间戳存入本地（pull/push 成功后调用） */
export function setLocalCloudTs(treeId, ts) {
  if (ts) localStorage.setItem(`zu_pu_cloud_ts_${treeId}`, ts)
}

// ── 只读分享 token ────────────────────────────────────────────

/**
 * 生成（或重置）分享 token，返回新 token 字符串
 * @param {string} treeId
 * @param {number|null} expiresInDays - null 表示永不过期
 * @param {string[]} hiddenFields - 要隐藏的字段，如 ['phones','birthDate','notes']
 * @param {string|null} passwordHash - 可选密码哈希（SHA-256 hex）
 */
export async function generateShareToken(treeId, expiresInDays = null, hiddenFields = [], passwordHash = null) {
  const token = crypto.randomUUID()
  const expiresAt = expiresInDays
    ? new Date(Date.now() + expiresInDays * 86400000).toISOString()
    : null
  const { data, error } = await supabase
    .from('trees')
    .update({
      share_token: token,
      share_expires_at: expiresAt,
      hidden_fields: hiddenFields,
      share_password_hash: passwordHash,
      share_failed_attempts: 0,
      share_blocked_until: null,
      share_access_count: 0,
      share_last_accessed_at: null,
    })
    .eq('id', treeId)
    .select('id')
  if (error) throw error
  if (!data?.length) {
    throw new Error('族谱尚未同步到云端，请先点击同步后再生成分享链接')
  }
  return token
}

/** 撤销分享（清除 token） */
export async function revokeShareToken(treeId) {
  const { error } = await supabase
    .from('trees')
    .update({
      share_token: null,
      share_expires_at: null,
      hidden_fields: [],
      share_password_hash: null,
      share_failed_attempts: 0,
      share_blocked_until: null,
    })
    .eq('id', treeId)
  if (error) throw error
}

/**
 * 获取当前族谱的分享配置，无 token 则返回 null
 * @returns {{ token: string, expiresAt: string|null, hiddenFields: string[], hasPassword: boolean, accessCount: number, lastAccessedAt: string|null } | null}
 */
export async function getShareToken(treeId) {
  const { data, error } = await supabase
    .from('trees')
    .select('share_token, share_expires_at, hidden_fields, share_password_hash, share_access_count, share_last_accessed_at')
    .eq('id', treeId)
    .single()
  if (error) throw error
  if (!data?.share_token) return null
  return {
    token:        data.share_token,
    expiresAt:    data.share_expires_at ?? null,
    hiddenFields: data.hidden_fields    ?? [],
    hasPassword:  Boolean(data.share_password_hash),
    accessCount:  Number(data.share_access_count ?? 0),
    lastAccessedAt: data.share_last_accessed_at ?? null,
  }
}

function mapShareError(code, fallback) {
  if (code === 'SHARE_EXPIRED') return new Error('分享链接已过期')
  if (code === 'SHARE_NOT_FOUND' || code === 'MISSING_TOKEN') return new Error('分享链接无效或已被撤销')
  if (code === 'SHARE_PASSWORD_REQUIRED') return new Error('分享链接需要访问密码')
  if (code === 'SHARE_PASSWORD_INVALID') return new Error('访问密码错误')
  if (code === 'SHARE_PASSWORD_BLOCKED') return new Error('密码错误次数过多，请稍后重试')
  return new Error(fallback || '读取分享数据失败')
}

/**
 * 通过 share_token 公开读取族谱数据（无需登录）。
 * 数据由 Edge Function 提供，避免匿名端直读业务表。
 * @returns {{ name, kinshipMode, hiddenFields, members, relationships }}
 */
export async function getTreeByShareToken(token, password = '') {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!baseUrl || !publishableKey) {
    throw new Error('Supabase 环境变量未配置')
  }

  const hasPassword = Boolean(password)
  const url = `${baseUrl}/functions/v1/share-tree?token=${encodeURIComponent(token)}`
  const res = await fetch(url, {
    method: hasPassword ? 'POST' : 'GET',
    headers: {
      apikey: publishableKey,
      'Content-Type': 'application/json',
    },
    body: hasPassword ? JSON.stringify({ token, password }) : undefined,
  })

  let payload = null
  try {
    payload = await res.json()
  } catch (e) {
    if (!res.ok) throw new Error('服务器返回了无效响应')
  }

  if (!res.ok) {
    throw mapShareError(payload?.error, payload?.message)
  }

  if (!payload || !Array.isArray(payload.members) || !Array.isArray(payload.relationships)) {
    throw new Error('分享数据格式错误')
  }

  return {
    name:          payload.name,
    kinshipMode:   payload.kinshipMode ?? 'default',
    dateCalendar:  normalizeDateCalendar(payload.dateCalendar),
    marriagePolicy: normalizeMarriagePolicy(payload.marriagePolicy),
    hiddenFields:  payload.hiddenFields ?? [],
    members:       payload.members,
    relationships: payload.relationships,
  }
}
