/**
 * owner 审合顺序：同作者多次提交必须按时间正序整包处理。
 * 另含发布闸门辅助（§1.1 A）：仍未结案的开放包。
 */

/** 与 UI / publishPending 同一句 */
export const PUBLISH_QUEUE_REASON = '请先处理完所有提交'

/**
 * 条目在服务端已不带状态（§11）：没有 status 视为「随包一起待处理」。
 * 保留对旧数据的兼容：显式 pending / conflict 仍算开放。
 */
export function isOpenItem(item) {
  if (!item || item.status === undefined || item.status === null) return true
  return item.status === 'pending' || item.status === 'conflict'
}

/**
 * 包是否仍待处理。
 * 只看提交级状态（§11）：条目不再携带状态，审合粒度就是整包。
 */
export function isOpenSubmission(sub) {
  return sub?.status === 'pending'
}

/**
 * 仍未结案的开放包 id（= status 为 pending）。
 * 已 accepted 但尚未发布的包不算「开放」：它们已经写入本地，
 * 属于「等发布」，不是「等审合」。
 * @param {Array<{ submissions?: object[] }>} groups
 */
export function unresolvedOpenSubmissionIds(groups = []) {
  const ids = []
  for (const g of groups) {
    for (const sub of g.submissions ?? []) {
      if (isOpenSubmission(sub)) ids.push(sub.id)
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
 * 提交是否已发布（§11.2）。
 *
 * 「已发布」不单独存，由时间推导：
 *   accepted 且 resolved_at < trees.updated_at
 *
 * 之所以成立：发布闸门保证「发布时刻不可能还有未结案的包」（§4.5），
 * 所以 updated_at 一推进，就意味着当时所有 accepted 的内容都已上线。
 *
 * @param {{ status?: string, resolvedAt?: string|null }} submission
 * @param {string|null} treeUpdatedAt 云端正式版当前 updated_at（原样字符串）
 */
export function isPublished(submission, treeUpdatedAt) {
  if (!submission || submission.status !== 'accepted') return false
  if (!submission.resolvedAt || !treeUpdatedAt) return false
  return submission.resolvedAt < treeUpdatedAt
}

/**
 * 从提交列表算出审合进度（§8.2 状态条）。
 *
 * 新模型下 pending 与 accepted 是两批互不重叠的包，不需要再相减：
 *   · 已合并 = 已接受（写入本地）的条数
 *   · 待合并 = 仍 pending 的条数
 *
 * @param {Array<{ status?: string, resolvedAt?: string|null, total?: number, items?: any[] }>} submissions
 * @param {string|null} treeUpdatedAt
 * @returns {{ merged: number, remaining: number, unpublished: number, published: number }}
 */
export function reviewProgress(submissions = [], treeUpdatedAt = null) {
  let merged = 0
  let remaining = 0
  let unpublished = 0
  let published = 0
  for (const sub of submissions) {
    const count = sub?.total ?? sub?.items?.length ?? 0
    if (sub?.status === 'pending') {
      remaining += count
      continue
    }
    if (sub?.status !== 'accepted') continue
    merged += count
    if (isPublished(sub, treeUpdatedAt)) published += 1
    else unpublished += count
  }
  return { merged, remaining, unpublished, published }
}

/**
 * owner 状态条文案：
 *   部分处理 → 「N 条已合并，M 条待合并」
 *   全部处理但未发布 → 「N 条已合并，待发布」
 */
export function reviewProgressLabel({ merged = 0, remaining = 0 } = {}) {
  if (remaining > 0) return `${merged} 条已合并，${remaining} 条待合并`
  return `${merged} 条已合并，待发布`
}
