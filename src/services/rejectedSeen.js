/**
 * editor 已读过的拒绝包。
 * 状态条「有变更被拒绝」只提示尚未打开「我的提交」看过的拒绝。
 */

const PREFIX = 'zu_pu_rejected_seen_'

function key(treeId) {
  return `${PREFIX}${treeId}`
}

export function getSeenRejectedIds(treeId) {
  if (!treeId) return new Set()
  try {
    const raw = localStorage.getItem(key(treeId))
    const list = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(list) ? list.filter(id => typeof id === 'string' && id) : [])
  } catch {
    return new Set()
  }
}

export function markRejectedSeen(treeId, submissionIds = []) {
  if (!treeId) return
  const ids = (submissionIds ?? []).filter(id => typeof id === 'string' && id)
  // 没有真实拒绝 id 时不写盘：空列表写入会凭空建出一个空 key，
  // 也会把「从未标记」和「已标记但没东西」混成同一状态。
  if (!ids.length) return
  const next = getSeenRejectedIds(treeId)
  for (const id of ids) next.add(id)
  localStorage.setItem(key(treeId), JSON.stringify([...next]))
}

export function unreadRejectedCount(submissions, treeId) {
  const seen = getSeenRejectedIds(treeId)
  return (submissions ?? []).filter(s => s?.status === 'rejected' && s.id && !seen.has(s.id)).length
}
