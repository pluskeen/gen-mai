/**
 * 婚姻制度规则（按族谱 marriagePolicy 决定能否并存多段存续婚姻）。
 *
 *  - plural   多段婚姻并存：任何一方都可以同时拥有多段存续婚姻（多妻 / 多夫等）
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

/** 本地日期的 YYYY-MM-DD（与表单日期同格式，可直接按字符串比较先后） */
export function todayIso(now = new Date()) {
  const p = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/**
 * 离婚日期的合理性：不早于任何一方出生、不晚于任何一方去世、不晚于今天。
 * 日期留空视为合法（离婚日期选填）。
 * @param {string} divorceDate
 * @param {Array<{ name?: string, birthDate?: string|null, deathDate?: string|null }>} parties 婚姻双方
 * @param {string} [today]
 * @returns {string|null} 问题描述，合理时为 null
 */
export function divorceDateIssue(divorceDate, parties, today = todayIso()) {
  if (!divorceDate) return null
  for (const p of parties) {
    if (p?.birthDate && divorceDate < p.birthDate) {
      return `离婚日期（${divorceDate}）早于「${p.name ?? '未知'}」的出生日期（${p.birthDate}）`
    }
    if (p?.deathDate && divorceDate > p.deathDate) {
      return `离婚日期（${divorceDate}）晚于「${p.name ?? '未知'}」的去世日期（${p.deathDate}）`
    }
  }
  if (divorceDate > today) return `离婚日期（${divorceDate}）晚于今天`
  return null
}
