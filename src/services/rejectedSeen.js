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
  const next = getSeenRejectedIds(treeId)
  for (const id of submissionIds) {
    if (typeof id === 'string' && id) next.add(id)
  }
  localStorage.setItem(key(treeId), JSON.stringify([...next]))
}

export function clearRejectedSeen(treeId) {
  if (!treeId) return
  localStorage.removeItem(key(treeId))
}

export function unreadRejectedCount(submissions, treeId) {
  const seen = getSeenRejectedIds(treeId)
  return (submissions ?? []).filter(s => s?.status === 'rejected' && s.id && !seen.has(s.id)).length
}
