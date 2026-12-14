/**
 * 同步破坏性收缩判定（纯函数，便于单测）。
 *
 * 背景：push_tree 是「整树替换」语义 —— payload 里没有的成员/关系会被删除。
 * 本地数据若不完整（换设备、清缓存、误操作、旧的整树覆盖残留），
 * 一次同步就能把云端全量静默覆盖掉。实测曾把 39 人 39 关系覆盖成 1 人 0 关系。
 *
 * 因此推送前比对「云端数量」与「本地待推送数量」，只在大规模丢失时要求确认，
 * 避免误伤「正常删掉一两个成员」这种日常操作。
 *
 * 规则：
 *   - 本地成员为空、云端非空 → 一律拦（最危险，通常是空库推云端）
 *   - 否则丢失人数 ≥ minLost 且 ≥ 云端比例的向上取整 → 拦
 *   - 其余放行
 */

/** 丢失人数下限；低于此值视为正常删改 */
export const SHRINK_MIN_LOST = 5
/** 丢失人数占云端比例下限 */
export const SHRINK_RATIO = 0.3

/**
 * @param {{ members: number, relationships: number }} cloud
 * @param {{ members: number, relationships: number }} local
 * @param {{ minLost?: number, ratio?: number }} [opts]
 * @returns {{ block: boolean, reason: 'empty-local'|'massive-loss'|null, lostMembers: number, lostRelationships: number }}
 */
export function evaluateShrink(cloud, local, opts = {}) {
  const minLost = opts.minLost ?? SHRINK_MIN_LOST
  const ratio   = opts.ratio ?? SHRINK_RATIO

  const cloudMembers = Math.max(0, cloud?.members ?? 0)
  const cloudRels    = Math.max(0, cloud?.relationships ?? 0)
  const localMembers = Math.max(0, local?.members ?? 0)
  const localRels    = Math.max(0, local?.relationships ?? 0)

  const lostMembers = cloudMembers - localMembers
  const lostRelationships = Math.max(0, cloudRels - localRels)

  if (lostMembers <= 0) {
    return { block: false, reason: null, lostMembers: 0, lostRelationships }
  }
  if (localMembers === 0) {
    return { block: true, reason: 'empty-local', lostMembers, lostRelationships }
  }
  const threshold = Math.max(minLost, Math.ceil(cloudMembers * ratio))
  if (lostMembers >= threshold) {
    return { block: true, reason: 'massive-loss', lostMembers, lostRelationships }
  }
  return { block: false, reason: null, lostMembers, lostRelationships }
}
