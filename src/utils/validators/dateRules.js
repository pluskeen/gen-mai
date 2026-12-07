import { CHILD_TYPES, RelationType } from '../../config/relationTypes'
import { divorceDateIssue } from '../../domain/marriageRules'

/** 日期合理性：W2–W4、W7 */

export function checkDateRules(ctx, members, relationships) {
  const { memberMap, pushIssue } = ctx

  // ── W2：父母出生日期晚于子女 ─────────────────────────────
  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType)) continue
    const parentId = r.memberId
    const childId  = r.relatedId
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

  // ── W7：离婚日期早于出生 / 晚于去世 / 晚于今天 ────────────
  for (const r of relationships) {
    if (r.relationType !== RelationType.DIVORCED) continue
    const date = r.attrs?.divorceDate
    const a = memberMap.get(r.memberId)
    const b = memberMap.get(r.relatedId)
    const issue = divorceDateIssue(date, [a, b])
    if (!issue) continue
    pushIssue({
      code: 'W7',
      severity: 'warning',
      category: 'date',
      memberId: r.memberId,
      relatedMemberId: r.relatedId,
      relationId: r.id,
      message: `${a?.name ?? '未知'} 与 ${b?.name ?? '未知'}：${issue}`,
      detail: '离婚日期与双方生卒日期矛盾。',
      suggestion: '请核对离婚日期或双方的出生、去世日期。',
    })
  }
}
