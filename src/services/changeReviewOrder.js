/**
 * owner 审合顺序：同作者多次提交必须按时间正序整包处理。
 * 另含「本机已处理待同步」的进度口径。
 *
 * 状态只有三态：
 *   pending   待合并（还没写进正式版）
 *   accepted  已合并并同步（内容已在正式版里）
 *   rejected  已拒绝
 * 「本机已处理、待同步」不是服务端状态，由本机清单记录（见 localReviewDecisions.js）。
 */

/** 包是否仍待处理（仅看提交级 status） */
export function isOpenSubmission(sub) {
  return sub?.status === 'pending'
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
 * 从提交列表算出审合进度（§8.2 状态条）。
 *
 * 服务端只返回 `pending`，所以「已处理」靠本机清单（accepted / rejected）区分：
 *   · 已合并 = 本机已接受且未同步的 pending 包 + accepted 历史包
 *   · 已拒绝 = 本机已拒绝且未同步的 pending 包 + rejected 历史包
 *   · 待合并 = 其余仍未决定的 pending 包
 *
 * @param {Array<{ id?: string, status?: string, total?: number, items?: any[] }>} submissions
 * @param {string[]} acceptedIds  本机已接受、尚未同步的包 id
 * @param {string[]} rejectedIds  本机已拒绝、尚未同步的包 id
 * @returns {{ merged: number, rejected: number, remaining: number }}
 */
export function reviewProgress(submissions = [], acceptedIds = [], rejectedIds = []) {
  const acceptedLocal = new Set(acceptedIds)
  const rejectedLocal = new Set(rejectedIds)
  let merged = 0
  let rejected = 0
  let remaining = 0
  for (const sub of submissions) {
    const count = sub?.total ?? sub?.items?.length ?? 0
    if (sub?.status === 'pending') {
      if (sub?.id && acceptedLocal.has(sub.id)) merged += count
      else if (sub?.id && rejectedLocal.has(sub.id)) rejected += count
      else remaining += count
      continue
    }
    if (sub?.status === 'accepted') merged += count
    else if (sub?.status === 'rejected') rejected += count
  }
  return { merged, rejected, remaining }
}

/**
 * owner 状态条 / 抽屉文案：
 *   还有未决定的        → 「N 条已合并，M 条待合并」（拒绝过的单独提一句）
 *   全部有决定、未同步   → 「N 条已处理，待同步」
 *   全部已同步          → 「N 条已合并」
 */
export function reviewProgressLabel({ merged = 0, rejected = 0, remaining = 0 } = {}) {
  const done = merged + rejected
  if (remaining > 0) {
    return rejected > 0
      ? `${merged} 条已合并、${rejected} 条已拒绝，${remaining} 条待合并`
      : `${merged + rejected} 条已处理，${remaining} 条待合并`
  }
  if (done > 0) return `${done} 条已处理，待同步`
  return '与云端一致'
}
