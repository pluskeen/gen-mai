import { CHILD_TYPES, PARENT_FIRST_TYPES } from '../../config/relationTypes'

/** 日期合理性：W2–W4 */

export function checkDateRules(ctx, members, relationships) {
  const { memberMap, pushIssue } = ctx

  // ── W2：父母出生日期晚于子女 ─────────────────────────────
  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType)) continue
    let parentId, childId
    if (PARENT_FIRST_TYPES.has(r.relationType)) {
      parentId = r.memberId
      childId  = r.relatedId
    } else {
      parentId = r.relatedId
      childId  = r.memberId
    }
    const parent = memberMap.get(parentId)
    const child  = memberMap.get(childId)
    if (parent?.birthDate && child?.birthDate && parent.birthDate > child.birthDate) {
      pushIssue({
        code: 'W2',
        severity: 'warning',
        category: 'date',
        memberId: parentId,
        message: `出生日期（${parent.birthDate}）晚于子女 ${child.name}（${child.birthDate}）`,
        detail: '长辈出生日期晚于晚辈，可能导致辈分推导异常。',
        suggestion: '请核对亲子关系方向或出生日期录入。',
      })
    }
  }

  // ── W3：死亡日期早于出生日期 ─────────────────────────────
  for (const m of members) {
    if (m.birthDate && m.deathDate && m.deathDate < m.birthDate) {
      pushIssue({
        code: 'W3',
        severity: 'warning',
        category: 'date',
        memberId: m.id,
        message: `死亡日期（${m.deathDate}）早于出生日期（${m.birthDate}）`,
        detail: '生卒日期先后顺序异常。',
        suggestion: '请修正出生或去世日期。',
      })
    }
  }

  // ── W4：出生日期缺失（影响排序称呼、辈分推导） ────────────
  for (const m of members) {
    if (!m.birthDate) {
      pushIssue({
        code: 'W4',
        severity: 'warning',
        category: 'date',
        memberId: m.id,
        message: '出生日期缺失',
        detail: '缺少出生日期时，同辈排序称呼和辈分推导可能不准确。',
        suggestion: '建议补充出生日期，至少补充年份。',
      })
    }
  }
}
