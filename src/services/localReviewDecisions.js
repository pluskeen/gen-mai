/**
 * localReviewDecisions.js
 * owner 在本机做完、但还没同步到云端的审合决定（每棵树一份）。
 *
 * 为什么只在本机：接受 / 拒绝都**不立刻写库**。
 *   · 接受 = 把包内容写进本机正式树（画布上立刻可见）
 *   · 拒绝 = 不改树内容，只记下「这一包不要了」，可带拒绝原因
 *   · 同步 = push_tree，把正式版与这两份清单在**同一个事务**里落库
 *
 * 所以「哪些包我已经处理过」只有本机知道。丢了不影响数据安全：
 * 服务端仍是 pending，下次登录会重新显示为「待合并」，重新处理即可。
 * 但必须随树一起清理，否则会指向已不属于本机的包。
 *
 * 两个存储键（前缀也登记在 storageSchema.TREE_DATA_PREFIXES 里）：
 *   zu_pu_accepted_subs_{treeId} → string[]            已接受、待同步的包 id
 *   zu_pu_rejected_subs_{treeId} → [{ id, note }]      已拒绝、待同步的包（含暂存原因）
 */

const ACCEPTED_PREFIX = 'zu_pu_accepted_subs_'
const REJECTED_PREFIX = 'zu_pu_rejected_subs_'

function storageKey(prefix, treeId) {
  return `${prefix}${treeId}`
}

function readList(prefix, treeId) {
  if (!treeId || typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(storageKey(prefix, treeId))
    const parsed = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeList(prefix, treeId, list) {
  if (!treeId || typeof localStorage === 'undefined') return
  if (!list?.length) {
    localStorage.removeItem(storageKey(prefix, treeId))
    return
  }
  localStorage.setItem(storageKey(prefix, treeId), JSON.stringify(list))
}

// ── 已接受 ────────────────────────────────────────────────────

/** 已接受、尚未同步的包 id（按接受顺序） */
export function getAcceptedSubmissions(treeId) {
  return readList(ACCEPTED_PREFIX, treeId).filter(id => typeof id === 'string' && id)
}

/**
 * 追加一批已接受的包。
 * @param {string} treeId
 * @param {string[]} ids
 * @returns {string[]} 追加后的完整清单
 */
export function addAcceptedSubmissions(treeId, ids) {
  const next = [...getAcceptedSubmissions(treeId), ...(ids ?? [])]
    .filter(id => typeof id === 'string' && id)
  const deduped = [...new Set(next)]
  writeList(ACCEPTED_PREFIX, treeId, deduped)
  return deduped
}

/** 只保留仍然有效的 id（服务端已结案 / 已不属于本机的包会被剔除） */
export function retainAcceptedSubmissions(treeId, ids) {
  const keep = new Set(ids ?? [])
  const next = getAcceptedSubmissions(treeId).filter(id => keep.has(id))
  writeList(ACCEPTED_PREFIX, treeId, next)
  return next
}

/** 清空的已接受清单（同步成功后这些包已在服务端结案） */
export function clearAcceptedSubmissions(treeId) {
  if (!treeId || typeof localStorage === 'undefined') return
  localStorage.removeItem(storageKey(ACCEPTED_PREFIX, treeId))
}

// ── 已拒绝 ────────────────────────────────────────────────────

function readRejected(treeId) {
  return readList(REJECTED_PREFIX, treeId)
    .filter(e => e && typeof e.id === 'string' && e.id)
    .map(e => ({ id: e.id, note: typeof e.note === 'string' && e.note ? e.note : null }))
}

/** 已拒绝、尚未同步的包（按拒绝顺序，含暂存的原因） */
export function getRejectedSubmissions(treeId) {
  return readRejected(treeId)
}

/**
 * 追加一批已拒绝的包。
 * @param {string} treeId
 * @param {Array<{ id: string, note?: string|null }>} entries
 * @returns {Array<{ id: string, note: string|null }>} 追加后的完整清单
 */
export function addRejectedSubmissions(treeId, entries) {
  const byId = new Map(readRejected(treeId).map(e => [e.id, e]))
  for (const e of entries ?? []) {
    if (!e?.id) continue
    const note = typeof e.note === 'string' && e.note.trim() ? e.note.trim() : null
    byId.set(e.id, { id: e.id, note })
  }
  const next = [...byId.values()]
  writeList(REJECTED_PREFIX, treeId, next)
  return next
}

/** 从已接受清单里移除「本次已经同步结案」的包，其余决定保留在队列里 */
function removeAcceptedSubmissions(treeId, ids) {
  const drop = new Set(ids ?? [])
  if (!drop.size) return getAcceptedSubmissions(treeId)
  const next = getAcceptedSubmissions(treeId).filter(id => !drop.has(id))
  writeList(ACCEPTED_PREFIX, treeId, next)
  return next
}

/** 从已拒绝清单里移除「本次已经同步结案」的包 */
function removeRejectedSubmissions(treeId, ids) {
  const drop = new Set(ids ?? [])
  if (!drop.size) return getRejectedSubmissions(treeId)
  const next = readRejected(treeId).filter(e => !drop.has(e.id))
  writeList(REJECTED_PREFIX, treeId, next)
  return next
}

/** 只保留仍然有效的已拒绝包 */
export function retainRejectedSubmissions(treeId, ids) {
  const keep = new Set(ids ?? [])
  const next = readRejected(treeId).filter(e => keep.has(e.id))
  writeList(REJECTED_PREFIX, treeId, next)
  return next
}

/** 撤回某一包的拒绝决定（同步前可改主意） */
export function removeRejectedSubmission(treeId, submissionId) {
  const next = readRejected(treeId).filter(e => e.id !== submissionId)
  writeList(REJECTED_PREFIX, treeId, next)
  return next
}

/** 某包的拒绝原因（本机暂存，同步时一起提交） */
export function getRejectNote(treeId, submissionId) {
  return readRejected(treeId).find(e => e.id === submissionId)?.note ?? null
}

/** 清空已拒绝清单（同步成功后服务端已结案） */
export function clearRejectedSubmissions(treeId) {
  if (!treeId || typeof localStorage === 'undefined') return
  localStorage.removeItem(storageKey(REJECTED_PREFIX, treeId))
}

/**
 * 同步成功：只清掉「这次真的传给服务端结案」的那些包。
 *
 * 不能整份清空 —— 显式清单同步（抽屉里的「同步」）只覆盖本机一部分包，
 * 其余本机决定仍然没有被服务端结案，清掉就会丢失「已接受、待同步」的事实，
 * 而内容已随这次整树推送进了正式版。
 *
 * @param {string} treeId
 * @param {{ resolvingSubmissionIds?: string[]|null, rejectingSubmissions?: Array<{id: string}>|null }} payload
 */
export function settleLocalResolved(treeId, payload) {
  if (!treeId) return
  removeAcceptedSubmissions(treeId, payload?.resolvingSubmissionIds ?? [])
  removeRejectedSubmissions(treeId, (payload?.rejectingSubmissions ?? []).map(e => e.id))
}

// ── 汇总口径 ──────────────────────────────────────────────────
// 「还有几笔本机处理没上云」是纯本机事实，可以离线算出来，用于：
//   · 状态条显示「N 条已处理，待同步」
//   · 左上角「全部同步」与退出登录时提示用户（可以一起同步，也可以放弃）

/**
 * 本次同步要一并结案的载荷。
 * 空清单一律收敛成 null，避免服务端把「空数组」当成「结案全部」。
 * @param {string} treeId
 * @returns {{ resolvingSubmissionIds: string[]|null, rejectingSubmissions: Array<{id: string, note: string|null}>|null }}
 */
export function localResolvePayload(treeId) {
  const accepted = getAcceptedSubmissions(treeId)
  const rejected = getRejectedSubmissions(treeId)
  return {
    resolvingSubmissionIds: accepted.length ? accepted : null,
    rejectingSubmissions:   rejected.length ? rejected : null,
  }
}

/** 两份清单一起清空（服务端已结案 / 整树被云端覆盖） */
function clearLocalResolved(treeId) {
  if (!treeId) return
  clearAcceptedSubmissions(treeId)
  clearRejectedSubmissions(treeId)
}

/**
 * 整树内容被云端数据覆盖时调用：两份清单必须一起作废。
 *
 * 否则会破坏「accepted 恒等于内容已在正式版里」这条不变量：
 * 接受过的内容随拉取被冲掉、包 id 还留着，下一次同步就会把包标成
 * accepted 而正式版里根本没有那些内容。
 * 包在云端仍是 pending，下次登录照常出现在抽屉里，重新处理即可。
 *
 * 只做「清盘」。UI 侧的广播必须同时发生，别直接调这里 ——
 * 用 `changeReviewStore.dropLocalDecisions(treeId)`，它把这个动作和广播绑死，
 * 避免调用方只清盘、忘了通知抽屉重读，拿着过期 id 去同步。
 */
export function dropLocalReviewDecisions(treeId) {
  clearLocalResolved(treeId)
}

/**
 * 从族谱列表里挑出「有本机已处理、尚未同步」的树。
 * @param {Array<{ id: string, name?: string }>} trees
 * @returns {Array<{ id: string, name: string, count: number, accepted: number, rejected: number }>}
 */
export function listTreesWithLocalResolved(trees = []) {
  const out = []
  for (const t of trees) {
    if (!t?.id) continue
    const accepted = getAcceptedSubmissions(t.id).length
    const rejected = getRejectedSubmissions(t.id).length
    if (!accepted && !rejected) continue
    out.push({ id: t.id, name: t.name ?? '当前族谱', count: accepted + rejected, accepted, rejected })
  }
  return out
}
