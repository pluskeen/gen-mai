/**
 * owner 审合顺序：同作者多次提交必须按时间正序整包处理。
 */

export function isOpenItem(item) {
  return item?.status === 'pending' || item?.status === 'conflict'
}

export function isOpenSubmission(sub) {
  return (sub?.items ?? []).some(isOpenItem)
}

/** 组内按提交时间从早到晚 */
export function sortSubmissionsAsc(submissions = []) {
  return [...submissions].sort((a, b) => {
    const ta = new Date(a.createdAt).getTime()
    const tb = new Date(b.createdAt).getTime()
    if (Number.isNaN(ta) && Number.isNaN(tb)) return 0
    if (Number.isNaN(ta)) return 1
    if (Number.isNaN(tb)) return -1
    return ta - tb
  })
}

/**
 * 同作者下，仅「仍有待处理条目」的最早一笔可合并 / 拒绝。
 * 更晚的提交在更早的处理完之前保持锁定。
 */
export function canMergeSubmission(submissions, submissionId) {
  if (!submissionId) return false
  const open = sortSubmissionsAsc(submissions).filter(isOpenSubmission)
  return open[0]?.id === submissionId
}

/** 绝对时间，便于对照多次提交的先后 */
export function formatSubmissionTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return String(ts)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
