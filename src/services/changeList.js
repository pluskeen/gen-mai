/**
 * 变更包列表翻页。
 *
 * `list` 单页上限 200。审合顺序与状态条计数依赖完整列表，
 * 必须跟 nextCursor 拉完，不能只拿第一页。
 */
import { compareCloudTimestamps } from '../utils/cloudTimestamp'
import { listChanges } from './changeSubmit'

const PAGE_LIMIT = 200
const MAX_PAGES = 50

function submissionsOf(data) {
  if (Array.isArray(data?.submissions)) return data.submissions
  return (data?.groups ?? []).flatMap(g => g.submissions ?? [])
}

function ownerVisible(sub, updatedAt) {
  if (!sub) return false
  if (sub.status === 'pending') return true
  if (!sub.resolvedAt || !updatedAt) return false
  return compareCloudTimestamps(sub.resolvedAt, updatedAt) > 0
}

function mergeOwnerGroups(pages) {
  const byAuthor = new Map()
  for (const page of pages) {
    for (const group of page?.groups ?? []) {
      const key = group.authorId ?? ''
      const prev = byAuthor.get(key)
      if (!prev) {
        byAuthor.set(key, {
          ...group,
          submissions: [...(group.submissions ?? [])],
        })
        continue
      }
      const seen = new Set(prev.submissions.map(s => s.id))
      for (const sub of group.submissions ?? []) {
        if (!seen.has(sub.id)) {
          prev.submissions.push(sub)
          seen.add(sub.id)
        }
      }
    }
  }
  return [...byAuthor.values()]
}

/**
 * 拉取某棵树当前可见的全部变更包（自动翻页）。
 * @returns {Promise<{ role: string, updatedAt: string, contentHash: string|null, groups?: object[], submissions?: object[] }>}
 */
export async function listAllChanges({ treeId, status } = {}) {
  const pages = []
  let cursor = null
  for (let i = 0; i < MAX_PAGES; i++) {
    const data = await listChanges({
      treeId,
      status,
      limit: PAGE_LIMIT,
      cursor: cursor || undefined,
    })
    pages.push(data ?? {})
    const next = data?.nextCursor
    if (!next || next === cursor) break
    cursor = next
  }

  const first = pages[0] ?? {}
  const updatedAt = first.updatedAt ?? null
  const role = first.role ?? null
  const contentHash = first.contentHash ?? null

  if (role === 'editor' || Array.isArray(first.submissions)) {
    const seen = new Set()
    const submissions = []
    for (const page of pages) {
      for (const sub of page.submissions ?? []) {
        if (!sub?.id || seen.has(sub.id)) continue
        seen.add(sub.id)
        submissions.push(sub)
      }
    }
    return { role, updatedAt, contentHash, submissions }
  }

  const groups = mergeOwnerGroups(pages).map(g => ({
    ...g,
    submissions: (g.submissions ?? []).filter(s => ownerVisible(s, updatedAt)),
  })).filter(g => g.submissions.length > 0)

  return { role, updatedAt, contentHash, groups }
}

export { submissionsOf }
