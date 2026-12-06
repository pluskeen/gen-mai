/**
 * 婚姻制度规则（按族谱 marriagePolicy 决定能否并存多段存续婚姻）。
 *
 *  - plural   多段婚姻并存：任何一方都可以同时拥有多段存续婚姻（多妻 / 多夫 / 平妻等）
 *  - monogamy 严格一夫一妻：同一成员同时只能有一段存续婚姻
 *
 * 非婚伴侣（partner）不是婚姻，不受上述限制。
 */
import { ACTIVE_SPOUSE_TYPES, MarriagePolicy, normalizeMarriagePolicy } from '../config/relationTypes'

/** 成员当前的存续婚姻边（可排除某条边，用于「恢复存续」时跳过自身） */
export function activeMarriagesOf(memberId, relationships, excludeRelId = null) {
  return relationships.filter(
    r =>
      r.id !== excludeRelId &&
      ACTIVE_SPOUSE_TYPES.has(r.relationType) &&
      (r.memberId === memberId || r.relatedId === memberId),
  )
}

/**
 * 某成员能否新增 / 恢复一段存续婚姻。
 * @returns {{ ok: boolean, conflicts: object[] }} conflicts 为与之冲突的现存存续婚姻边
 */
export function checkActiveMarriageAllowed(policy, memberId, relationships, excludeRelId = null) {
  if (normalizeMarriagePolicy(policy) !== MarriagePolicy.MONOGAMY) return { ok: true, conflicts: [] }
  const conflicts = activeMarriagesOf(memberId, relationships, excludeRelId)
  return { ok: conflicts.length === 0, conflicts }
}

export function isMonogamy(policy) {
  return normalizeMarriagePolicy(policy) === MarriagePolicy.MONOGAMY
}
