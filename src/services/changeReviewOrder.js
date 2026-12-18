/**
 * owner 审合顺序：同作者多次提交必须按时间正序整包处理。
 * 另含发布闸门辅助（§1.1 A）：未纳入本机待发布清单的开放包。
 */

/** 与 UI / publishPending 同一句 */
export const PUBLISH_QUEUE_REASON = '请先处理完所有提交'

export function isOpenItem(item) {
  return item?.status === 'pending' || item?.status === 'conflict'
}

export function isOpenSubmission(sub) {
  if ((sub?.items ?? []).some(isOpenItem)) return true
  // list 摘要偶发无 items 时回退 counts
  const pending = sub?.counts?.pending ?? 0
  const conflict = sub?.counts?.conflict ?? 0
  return pending + conflict > 0
}

/**
 * 仍待处理的开放包 id：开放，且尚未写入本机待发布清单。
 * @param {Array<{ submissions?: object[] }>} groups
 * @param {Array<{ submissionId: string }>} pendingResolutions
 */
export function unresolvedOpenSubmissionIds(groups = [], pendingResolutions = []) {
  const accepted = new Set(pendingResolutions.map(e => e.submissionId))
  const ids = []
  for (const g of groups) {
    for (const sub of g.submissions ?? []) {
      if (isOpenSubmission(sub) && !accepted.has(sub.id)) ids.push(sub.id)
    }
  }
  return ids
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

/**
 * 写入本地后还没发布时的条数拆分（§8.2 状态条）。
 *
 * 未发布前服务端条目仍是 pending，`pendingTotal` 里含已写入的那些，
 * 必须减掉 merged，否则「已合并」与「待合并」会重复计数。
 *
 * @param {{ pendingTotal: number, merged: number }} params
 * @returns {{ merged: number, remaining: number }}
 */
export function splitReviewProgress({ pendingTotal = 0, merged = 0 } = {}) {
  const already = Math.max(0, merged)
  return { merged: already, remaining: Math.max(0, pendingTotal - already) }
}

/**
 * owner 状态条文案：部分写入 → 「N 条已合并，M 条待合并」；
 * 全部写入（队列里已无其它开放条目）→ 「N 条已合并，待发布」。
 */
export function reviewProgressLabel({ merged = 0, remaining = 0 } = {}) {
  if (remaining > 0) return `${merged} 条已合并，${remaining} 条待合并`
  return `${merged} 条已合并，待发布`
}
