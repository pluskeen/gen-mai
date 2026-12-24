/**
 * syncService.js
 * 负责本地 treeStore 数据与 Supabase 云端的双向同步。
 *
 * 命名约定：本地 camelCase ↔ DB snake_case
 *
 * 同步流程（push）：调用数据库函数 push_tree，在一个事务内完成
 *   乐观锁校验 → 写 tree 行 → upsert members / relationships → 删除云端多余行，
 *   中途失败整体回滚，不会留下半套数据。
 *
 * 同步流程（pull）：
 *   拉取 tree / members / relationships，转换为本地格式返回
 */

import { normalizeMarriagePolicy } from '../config/relationTypes'
import { supabase } from './supabaseClient'

function normalizeTitleAliases(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [code, label] of Object.entries(raw)) {
    if (typeof label === 'string' && label) out[code] = label
  }
  return out
}

// ── 本地 → DB 行 ────────────────────────────────────────────

function memberToRow(m) {
  return {
    id:          m.id,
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
    attrs:                m.attrs              ?? {},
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
    attrs:               row.attrs                 ?? {},
    createdAt:           row.created_at,
    updatedAt:           row.updated_at,
  }
}

function normalizeDateCalendar(value) {
  return value === 'lunar' ? 'lunar' : 'solar'
}

function relToRow(r) {
  return {
    id:            r.id,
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

// ── 同步（本机 → 云端）──────────────────────────────────────

/** push_tree 乐观锁未命中时数据库抛出的 SQLSTATE */
const SYNC_CONFLICT_CODE = 'GM409'
/** push_tree 服务端结构校验失败时抛出的 SQLSTATE */
const PAYLOAD_INVALID_CODE = '22023'
/** push_tree 结案清单里有包已被别处处理时抛出的 SQLSTATE */
const RESOLVE_MISMATCH_CODE = 'GM426'

/** 推送遇到乐观锁冲突时抛出：expectedCloudTs 传入后，云端 trees.updated_at 在检测后已被其他设备改写 */
export class SyncConflictError extends Error {
  constructor() {
    super('云端数据已更新，需要先处理冲突')
    this.code = 'SYNC_CONFLICT'
  }
}

/** 服务端结构校验失败时抛出：payload 含不可能入库的脏数据（引用缺失、重复 id 等） */
export class TreePayloadInvalidError extends Error {
  constructor(problems = []) {
    super(problems[0]?.message ?? '数据校验未通过')
    this.code = 'TREE_PAYLOAD_INVALID'
    this.problems = problems
  }

  /** 汇总成单行，供 toast 显示 */
  get summary() {
    if (!this.problems.length) return '数据校验未通过'
    return this.problems.map(p => `${p.message}（${p.items?.length ?? 0} 处）`).join('；')
  }
}

/** 同步时本机清单里的包已被别处处理（GM426）：整笔回滚，刷新后重试 */
export class ResolveMismatchError extends Error {
  constructor(detail = '') {
    super('变更状态已变化，请刷新后重试')
    this.code = 'RESOLVE_MISMATCH'
    this.detail = detail
  }
}

/** 同一账号下族谱重名时抛出（数据库 trees_user_name_unique） */
export class TreeNameTakenError extends Error {
  constructor(name = '') {
    super(`已有同名族谱「${name}」，请换一个名称`)
    this.code = 'TREE_NAME_TAKEN'
    this.treeName = name
  }
}

/**
 * 把 Postgres 的唯一约束冲突翻成人话。
 *
 * 约束名是唯一可靠的判据：中文提示 / error.code 在 PostgREST 与 RPC 两条链路
 * 上表现不一致，唯独 23505 + constraint 稳定。非重名错误原样返回，不吞信息。
 */
export function toReadableTreeError(error, treeName = '') {
  const isDupName =
    error?.code === '23505' && String(error?.message ?? '').includes('trees_user_name_unique')
  if (isDupName) return new TreeNameTakenError(treeName)
  return error
}

/**
 * 从 Postgres 错误的 detail 里解析结构化问题。
 * push_tree 用 DETAIL 承载 validate_tree_payload 的 JSON 数组。
 */
function parsePayloadProblems(error) {
  const raw = error?.details ?? error?.detail ?? ''
  if (typeof raw !== 'string' || !raw.trim().startsWith('[')) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * 可推送的关系：两端成员都在本族谱、不是自己连自己；
 * 同 id 或同一条关系（两端 + 类型）重复时只保留第一条，与云端唯一约束一致。
 */
function pushableRelationships(relationships, memberIdSet) {
  const seenIds = new Set()
  const seenEdges = new Set()
  return relationships.filter(r => {
    if (!memberIdSet.has(r.memberId) || !memberIdSet.has(r.relatedId) || r.memberId === r.relatedId) return false
    const edgeKey = `${r.memberId}|${r.relatedId}|${r.relationType}`
    if (seenIds.has(r.id) || seenEdges.has(edgeKey)) return false
    seenIds.add(r.id)
    seenEdges.add(edgeKey)
    return true
  })
}

/**
 * 把整棵族谱推送到云端（一个事务内完成，见 push_tree）。
 *
 * 「同步」= 推送正式树 + 把本机已处理的提交一并结案。两件事在同一事务里，
 * 所以库里永远不会出现「内容已上云、包还是 pending」或反向的错位。
 *
 * @param {string|null} expectedCloudTs - 乐观锁基准：仅当云端 trees.updated_at 仍等于此值才允许推送；
 *   null 表示首次同步 / 强制覆盖
 * @param {{ resolvingSubmissionIds?: string[]|null, rejectingSubmissions?: Array<{id: string, note?: string|null}>|null }} [options]
 *   本次同步要一并结案的变更包：接受的标 accepted，拒绝的标 rejected（可带原因）。
 *   不传就是「只推正式树」，树上残留的 pending 包原样留下（下次登录仍可见）。
 * @returns {{ updatedAt: string }} 本次写入云端的 updated_at，供调用方记录为新的本地基准时间戳
 */
export async function pushTree(treeId, treeName, familyData, expectedCloudTs = null, options = {}) {
  const { members, relationships } = familyData
  const memberIdSet = new Set(members.map(m => m.id))
  const resolving = nonEmptyIdList(options.resolvingSubmissionIds)
  const rejecting = nonEmptyRejections(options.rejectingSubmissions)
  const { data, error } = await supabase.rpc('push_tree', {
    p_tree: {
      id:              treeId,
      name:            treeName,
      title_aliases:   normalizeTitleAliases(familyData.titleAliases),
      date_calendar:   normalizeDateCalendar(familyData.dateCalendar),
      marriage_policy: normalizeMarriagePolicy(familyData.marriagePolicy),
    },
    p_members:             members.map(memberToRow),
    p_relationships:       pushableRelationships(relationships, memberIdSet).map(relToRow),
    p_expected_updated_at: expectedCloudTs,
    p_resolving:           resolving,
    p_rejecting:           rejecting,
  })
  if (error) {
    if (error.code === SYNC_CONFLICT_CODE) throw new SyncConflictError()
    if (error.code === PAYLOAD_INVALID_CODE) throw new TreePayloadInvalidError(parsePayloadProblems(error))
    if (error.code === RESOLVE_MISMATCH_CODE) throw new ResolveMismatchError(error.details ?? error.message ?? '')
    // 重名：RPC 里抛的类名是 trees_user_name_unique，判据与表更新一致
    throw toReadableTreeError(error, treeName)
  }
  return { updatedAt: data }
}

/** 空数组等价于「没有要结案的包」，不能变成「结案全部」 */
function nonEmptyIdList(ids) {
  return Array.isArray(ids) && ids.length ? ids : null
}

/** 拒绝清单：`[{ id, note }]`，note 留空就不改名下的原值 */
function nonEmptyRejections(entries) {
  const list = (Array.isArray(entries) ? entries : [])
    .filter(e => e && typeof e.id === 'string' && e.id)
    .map(e => ({
      id:   e.id,
      note: typeof e.note === 'string' && e.note.trim() ? e.note.trim().slice(0, 100) : null,
    }))
  return list.length ? list : null
}

// ── 拉取（云端 → 本地）──────────────────────────────────────

/** trees 表对外可读列白名单（不含 share_* / hidden_fields 等敏感列） */
const TREE_PUBLIC_COLUMNS =
  'id, user_id, name, title_aliases, date_calendar, marriage_policy, created_at, updated_at, content_hash'

/**
 * 从 Supabase 拉取族谱数据，返回本地格式。
 * @returns {{ name: string, titleAliases: Record<string, string>, dateCalendar: string, marriagePolicy: string, members: any[], relationships: any[], updatedAt: string, contentHash: string|null }}
 */
export async function pullTree(treeId) {
  const [treeRes, membersRes, relsRes] = await Promise.all([
    supabase.from('trees').select(TREE_PUBLIC_COLUMNS).eq('id', treeId).single(),
    supabase.from('members').select('*').eq('tree_id', treeId),
    supabase.from('relationships').select('*').eq('tree_id', treeId),
  ])

  if (treeRes.error) throw treeRes.error
  // 成员 / 关系查询失败时 data 为 null。若收成 [] 再写本地，会把本机整树盖成空图。
  if (membersRes.error) throw membersRes.error
  if (relsRes.error) throw relsRes.error
  if (!Array.isArray(membersRes.data) || !Array.isArray(relsRes.data)) {
    throw new Error('拉取族谱数据不完整')
  }

  return {
    name:          treeRes.data.name,
    titleAliases:  normalizeTitleAliases(treeRes.data.title_aliases),
    dateCalendar:  normalizeDateCalendar(treeRes.data.date_calendar),
    marriagePolicy: normalizeMarriagePolicy(treeRes.data.marriage_policy),
    updatedAt:     treeRes.data.updated_at,
    contentHash:   treeRes.data.content_hash ?? null,
    members:       membersRes.data.map(rowToMember),
    relationships: relsRes.data.map(rowToRel),
  }
}

// ── 获取用户所有云端族谱列表 ──────────────────────────────────

/**
 * 我拥有 ∪ 我协作的族谱；每项带 my_role（'owner'|'editor'）与 user_id。
 * @returns {{ id, user_id, name, created_at, updated_at, date_calendar, marriage_policy, my_role }[]}
 */
export async function fetchCloudTrees(userId) {
  const listCols = 'id, user_id, name, created_at, updated_at, date_calendar, marriage_policy'

  const [ownedRes, collabRes] = await Promise.all([
    supabase
      .from('trees')
      .select(listCols)
      .eq('user_id', userId)
      .order('created_at'),
    supabase
      .from('tree_collaborators')
      .select('tree_id, role')
      .eq('user_id', userId),
  ])
  if (ownedRes.error) throw ownedRes.error
  if (collabRes.error) throw collabRes.error

  const owned = (ownedRes.data ?? []).map(t => ({ ...t, my_role: 'owner' }))
  const ownedIds = new Set(owned.map(t => t.id))

  const collabRows = (collabRes.data ?? []).filter(r => r.tree_id && !ownedIds.has(r.tree_id))
  const collabIds = [...new Set(collabRows.map(r => r.tree_id))]

  let shared = []
  if (collabIds.length > 0) {
    const { data, error } = await supabase
      .from('trees')
      .select(listCols)
      .in('id', collabIds)
      .order('created_at')
    if (error) throw error
    // 协作只有「可编辑」一种角色
    shared = (data ?? []).map(t => ({ ...t, my_role: 'editor' }))
  }

  return [...owned, ...shared]
}

/**
 * 仅更新族谱元数据（名称 / 日期偏好 / 婚姻制度），不触碰 members / relationships。
 * 用于设置弹框保存，避免用可能不完整的本地成员数据整树覆盖云端。
 * 仅所有者可改；协作者不可改名称或其它元数据。
 * @returns {{ updatedAt: string }}
 */
export async function updateTreeMeta(treeId, { name, dateCalendar, marriagePolicy }) {
  // updated_at 已收回写权限：版本号由数据库触发器按内容变更单调推进
  const patch = {}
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
  if (error) throw toReadableTreeError(error, patch.name ?? '')
  if (!data?.length) {
    throw new Error('族谱尚未同步到云端，请先同步后再改设置')
  }
  return { updatedAt: data[0].updated_at ?? getLocalCloudTs(treeId) }
}

// ── 删除云端族谱 ─────────────────────────────────────────────

export async function deleteCloudTree(treeId) {
  const { error } = await supabase.from('trees').delete().eq('id', treeId)
  if (error) throw error
}

// ── 冲突检测辅助 ───────────────────────────────────────────────

/** 读取云端某树的成员 / 关系数量（只取 count，不传数据体） */
export async function getCloudCounts(treeId) {
  const members = await supabase
    .from('members')
    .select('id', { count: 'exact', head: true })
    .eq('tree_id', treeId)
  if (members.error) throw members.error
  const rels = await supabase
    .from('relationships')
    .select('id', { count: 'exact', head: true })
    .eq('tree_id', treeId)
  if (rels.error) throw rels.error
  return {
    members:       members.count ?? 0,
    relationships: rels.count ?? 0,
  }
}

/** 获取云端 trees.updated_at（用于冲突检测） */
export async function getCloudUpdatedAt(treeId) {
  // maybeSingle：云端无此树 / RLS 不可读时返回 null，避免 .single() 的 406
  const { data, error } = await supabase
    .from('trees')
    .select('updated_at')
    .eq('id', treeId)
    .maybeSingle()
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

/**
 * 读取本地记录的上次云端内容指纹。
 * 与时间戳不同，指纹只在内容真的变化时才变 —— 陈旧判定以此为准。
 */
export function getLocalCloudHash(treeId) {
  return localStorage.getItem(`zu_pu_cloud_hash_${treeId}`) ?? null
}

/** 将云端内容指纹存入本地（pull/push / 读取云端版本后调用） */
export function setLocalCloudHash(treeId, hash) {
  if (typeof hash === 'string' && hash) {
    localStorage.setItem(`zu_pu_cloud_hash_${treeId}`, hash)
  }
}

// ── 只读分享 token ────────────────────────────────────────────

/**
 * 生成（或重置）分享 token，返回新 token 字符串。
 * 分享配置存于 tree_share_settings，仅 owner 可经 RPC 读写（列级权限已从 trees 收回）。
 * @param {string} treeId
 * @param {number|null} expiresInDays - null 表示永不过期
 * @param {string[]} hiddenFields - 要隐藏的字段，如 ['phones','birthDate','notes']
 * @param {string|null} passwordHash - 可选密码哈希（SHA-256 hex）
 */
export async function generateShareToken(treeId, expiresInDays = null, hiddenFields = [], passwordHash = null) {
  const { data, error } = await supabase.rpc('set_tree_share', {
    p_tree_id:         treeId,
    p_expires_in_days: expiresInDays,
    p_hidden_fields:   hiddenFields ?? [],
    p_password_hash:   passwordHash,
  })
  if (error) throw error
  if (!data?.token) {
    throw new Error('族谱尚未同步到云端，请先点击同步后再生成分享链接')
  }
  return data.token
}

/** 撤销分享（清除 token） */
export async function revokeShareToken(treeId) {
  const { error } = await supabase.rpc('revoke_tree_share', { p_tree_id: treeId })
  if (error) throw error
}

/**
 * 获取当前族谱的分享配置，无 token 则返回 null。
 * @returns {{ token: string, expiresAt: string|null, hiddenFields: string[], hasPassword: boolean, accessCount: number, lastAccessedAt: string|null } | null}
 */
export async function getShareToken(treeId) {
  const { data, error } = await supabase.rpc('get_tree_share', { p_tree_id: treeId })
  if (error) throw error
  if (!data?.token) return null
  return {
    token:        data.token,
    expiresAt:    data.expiresAt ?? null,
    hiddenFields: data.hiddenFields ?? [],
    hasPassword:  Boolean(data.hasPassword),
    accessCount:  Number(data.accessCount ?? 0),
    lastAccessedAt: data.lastAccessedAt ?? null,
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
 * @returns {{ name, titleAliases, hiddenFields, members, relationships }}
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
    titleAliases:  normalizeTitleAliases(payload.titleAliases),
    dateCalendar:  normalizeDateCalendar(payload.dateCalendar),
    marriagePolicy: normalizeMarriagePolicy(payload.marriagePolicy),
    hiddenFields:  payload.hiddenFields ?? [],
    members:       payload.members,
    relationships: payload.relationships,
  }
}
