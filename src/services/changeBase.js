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

/**
 * 基线格式版本。
 *
 * v1 没有版本号，曾因「本机还没装载就先建基线」而固化成空图
 * （表现为刚接受邀请就整棵树待提交，27 = 14 人 + 13 关系）。
 * 那些基线数值上看着合法，无法从内容反推，只能靠版本号一次性作废。
 * 递增此值 = 让所有旧基线在下一次读取时失效并重建。
 *
 * v3：增加 cloudHash。陈旧判定改用内容指纹（时间戳会被无变化的推送推进，
 * 见 20261215000001_content_hash.sql），v2 基线没有该字段，需重建。
 */
const BASE_VERSION = 3

function key(treeId) {
  return `${PREFIX}${treeId}`
}

/**
 * @returns {{ cloudUpdatedAt: string, cloudHash: string|null, members: any[], relationships: any[], titleAliases: Record<string,string> } | null}
 */
export function getSubmittedBase(treeId) {
  if (!treeId) return null
  try {
    const raw = localStorage.getItem(key(treeId))
    if (!raw) return null
    const data = JSON.parse(raw)
    if (typeof data?.cloudUpdatedAt !== 'string') return null
    // 旧版本基线：内容可能是被污染的空图，直接丢弃让它重建
    if (data.version !== BASE_VERSION) {
      localStorage.removeItem(key(treeId))
      return null
    }
    return {
      cloudUpdatedAt: data.cloudUpdatedAt,
      cloudHash:      typeof data.cloudHash === 'string' ? data.cloudHash : null,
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
 * @param {{ cloudUpdatedAt: string, cloudHash?: string|null, members: any[], relationships: any[], titleAliases?: Record<string,string> }} base
 */
export function saveSubmittedBase(treeId, base) {
  if (!treeId || typeof base?.cloudUpdatedAt !== 'string') return
  localStorage.setItem(key(treeId), JSON.stringify({
    version:        BASE_VERSION,
    cloudUpdatedAt: base.cloudUpdatedAt,
    cloudHash:      typeof base.cloudHash === 'string' ? base.cloudHash : null,
    members:        base.members ?? [],
    relationships:  base.relationships ?? [],
    titleAliases:   base.titleAliases ?? {},
  }))
}

export function clearSubmittedBase(treeId) {
  if (treeId) localStorage.removeItem(key(treeId))
}
