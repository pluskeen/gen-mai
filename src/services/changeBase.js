/**
 * changeBase.js
 * 协作者的「已提交基线」：算下次 diff 的参照物。
 *
 * 存两样东西：
 *   cloudUpdatedAt —— 这份基线对应的正式云端版本（提交时作为 based_on_updated_at）
 *   graph          —— 基线当时的整树快照（members / relationships / titleAliases）
 *
 * 为什么基线要带 cloudUpdatedAt：
 *   - 提交后本地把「提交后的整树」设为新基线，但云端版本没变，
 *     所以 cloudUpdatedAt 仍是同一个值，下次提交才能继续通过基线校验；
 *   - 拉取正式版成功后，基线整体替换为云端快照，cloudUpdatedAt 随之更新。
 *
 * 时间戳一律字符串原样透传：trees.updated_at 是微秒精度，
 * 一经 new Date().toISOString() 就被截断到毫秒，基线校验会永久失败。
 */

const PREFIX = 'zu_pu_submitted_base_'

function key(treeId) {
  return `${PREFIX}${treeId}`
}

/**
 * @returns {{ cloudUpdatedAt: string, members: any[], relationships: any[], titleAliases: Record<string,string> } | null}
 */
export function getSubmittedBase(treeId) {
  if (!treeId) return null
  try {
    const raw = localStorage.getItem(key(treeId))
    if (!raw) return null
    const data = JSON.parse(raw)
    if (typeof data?.cloudUpdatedAt !== 'string') return null
    return {
      cloudUpdatedAt: data.cloudUpdatedAt,
      members:        Array.isArray(data.members) ? data.members : [],
      relationships:  Array.isArray(data.relationships) ? data.relationships : [],
      titleAliases:   data.titleAliases && typeof data.titleAliases === 'object' && !Array.isArray(data.titleAliases)
        ? data.titleAliases
        : {},
    }
  } catch {
    return null
  }
}

/**
 * @param {string} treeId
 * @param {{ cloudUpdatedAt: string, members: any[], relationships: any[], titleAliases?: Record<string,string> }} base
 */
export function saveSubmittedBase(treeId, base) {
  if (!treeId || typeof base?.cloudUpdatedAt !== 'string') return
  localStorage.setItem(key(treeId), JSON.stringify({
    cloudUpdatedAt: base.cloudUpdatedAt,
    members:        base.members ?? [],
    relationships:  base.relationships ?? [],
    titleAliases:   base.titleAliases ?? {},
  }))
}

export function clearSubmittedBase(treeId) {
  if (treeId) localStorage.removeItem(key(treeId))
}
