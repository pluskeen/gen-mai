import { ACTIVE_SPOUSE_TYPES, PARENT_FIRST_TYPES, RelationType, UNION_TYPES } from '../../config/relationTypes'
import { isMonogamy } from '../../domain/marriageRules'
import { attrsOf, parentChildOf } from '../../domain/unionAttrs'

/** 关系结构：R0/R0T、E0–E3/E5–E6、W1 */

export function checkRelationRules(ctx, members, relationships) {
  const { memberMap, memberName, pushIssue } = ctx
  const relationTypeSet = new Set(Object.values(RelationType))

  // ── R0：关系引用不存在成员 / 类型非法 ───────────────────
  for (const r of relationships) {
    const fromExists = memberMap.has(r.memberId)
    const toExists = memberMap.has(r.relatedId)

    if (!relationTypeSet.has(r.relationType)) {
      pushIssue({
        code: 'R0T',
        severity: 'error',
        category: 'relationship',
        memberId: r.memberId,
        relatedMemberId: r.relatedId,
        relationId: r.id,
        message: `存在未知关系类型：${r.relationType}`,
        detail: '该关系类型不在系统支持列表中。',
        suggestion: '请删除后重新创建为合法关系类型。',
      })
      continue
    }

    if (!fromExists || !toExists) {
      pushIssue({
        code: 'R0',
        severity: 'error',
        category: 'relationship',
        memberId: fromExists ? r.memberId : (toExists ? r.relatedId : null),
        relatedMemberId: r.relatedId,
        relationId: r.id,
        message: '关系引用了不存在的成员',
        detail: `关系端点 memberId=${r.memberId} relatedId=${r.relatedId}`,
        suggestion: '请删除该关系，或补齐缺失成员后重新建立关系。',
      })
    }
  }

  // ── E1：同一人存在多段存续婚姻（仅「严格一夫一妻」族谱） ───
  if (isMonogamy(ctx.options?.marriagePolicy)) {
    for (const m of members) {
      const activeSpouses = relationships.filter(
        r => ACTIVE_SPOUSE_TYPES.has(r.relationType) &&
             (r.memberId === m.id || r.relatedId === m.id)
      )
      if (activeSpouses.length > 1) {
        pushIssue({
          code: 'E1',
          severity: 'error',
          category: 'relationship',
          memberId: m.id,
          message: `存在 ${activeSpouses.length} 段存续婚姻`,
          detail: '当前族谱设置为「仅一段存续婚姻」，同一成员只能有一段存续婚姻关系。',
          suggestion: '请将历史婚姻改为“前配偶”，或在族谱设置中改为「多段婚姻并存」。',
        })
      }
    }
  }

  // ── W5/W6：子女「另一方父/母」与婚姻 / 伴侣记录是否一致 ───
  const unionPartners = new Map() // memberId -> Set<partnerId>
  for (const r of relationships) {
    if (!UNION_TYPES.has(r.relationType)) continue
    if (!unionPartners.has(r.memberId)) unionPartners.set(r.memberId, new Set())
    if (!unionPartners.has(r.relatedId)) unionPartners.set(r.relatedId, new Set())
    unionPartners.get(r.memberId).add(r.relatedId)
    unionPartners.get(r.relatedId).add(r.memberId)
  }
  for (const r of relationships) {
    const pc = parentChildOf(r)
    if (!pc || !memberMap.has(pc.parentId) || !memberMap.has(pc.childId)) continue
    const attrs = attrsOf(r)
    const partners = unionPartners.get(pc.parentId) ?? new Set()

    if ('otherParentId' in attrs) {
      const other = attrs.otherParentId
      if (other != null && !memberMap.has(other)) {
        pushIssue({
          code: 'W5',
          severity: 'warning',
          category: 'relationship',
          memberId: pc.childId,
          relatedMemberId: pc.parentId,
          relationId: r.id,
          message: `「${memberName(pc.childId)}」记录的另一方父/母已不存在（可能已被删除）`,
          detail: '另一方成员被删除后，子女归属仍指向该成员；从回收站恢复后会自动生效。',
          suggestion: '请从回收站恢复该成员，或在「子女归属」中重新选择另一方 / 标为不详。',
        })
      } else if (other != null && !partners.has(other)) {
        pushIssue({
          code: 'W5',
          severity: 'warning',
          category: 'relationship',
          memberId: pc.childId,
          relatedMemberId: pc.parentId,
          relationId: r.id,
          message: `「${memberName(pc.childId)}」的另一方父/母「${memberName(other)}」与「${memberName(pc.parentId)}」没有婚姻或伴侣记录`,
          detail: '子女归属的另一方应是该父/母的配偶、前配偶或伴侣。',
          suggestion: '请补充两人之间的婚姻/伴侣关系，或在「子女归属」中调整另一方。',
        })
      }
    } else if (partners.size >= 2) {
      pushIssue({
        code: 'W6',
        severity: 'warning',
        category: 'relationship',
        memberId: pc.childId,
        relatedMemberId: pc.parentId,
        relationId: r.id,
        message: `「${memberName(pc.parentId)}」有多段婚姻/伴侣，「${memberName(pc.childId)}」属于哪一段尚未确认`,
        detail: '未确认另一方父/母时，亲属称谓（如嫡母、庶母、同母/异母）无法准确推导。',
        suggestion: '请在「子女归属」中为该子女选择另一方，或标记为不详。',
      })
    }
  }

  // ── E0：重复关系（同向同类型） ──────────────────────────
  const relDupMap = new Map()
  for (const r of relationships) {
    const key = `${r.memberId}->${r.relatedId}::${r.relationType}`
    if (!relDupMap.has(key)) relDupMap.set(key, [])
    relDupMap.get(key).push(r)
  }
  for (const list of relDupMap.values()) {
    if (list.length <= 1) continue
    for (const r of list) {
      pushIssue({
        code: 'E0',
        severity: 'error',
        category: 'relationship',
        memberId: r.memberId,
        relatedMemberId: r.relatedId,
        relationId: r.id,
        message: `重复关系：${memberName(r.relatedId)}（${r.relationType}）`,
        detail: `该关系重复 ${list.length} 次。`,
        suggestion: '保留一条关系，删除其余重复项。',
      })
    }
  }

  // ── E2/E3：同一人有两条或以上父亲/母亲关系 ──────────────
  // 同时统计 child→parent（father/mother）与 parent→child（son/daughter/adopted_*）两种落库方向
  const fatherCount = new Map() // childId -> count
  const motherCount = new Map()

  for (const r of relationships) {
    if (r.relationType === RelationType.FATHER) {
      fatherCount.set(r.memberId, (fatherCount.get(r.memberId) ?? 0) + 1)
      continue
    }
    if (r.relationType === RelationType.MOTHER) {
      motherCount.set(r.memberId, (motherCount.get(r.memberId) ?? 0) + 1)
      continue
    }
    if (PARENT_FIRST_TYPES.has(r.relationType)) {
      const parent = memberMap.get(r.memberId)
      if (parent?.gender === 'male') {
        fatherCount.set(r.relatedId, (fatherCount.get(r.relatedId) ?? 0) + 1)
      } else if (parent?.gender === 'female') {
        motherCount.set(r.relatedId, (motherCount.get(r.relatedId) ?? 0) + 1)
      }
    }
  }

  for (const [childId, count] of fatherCount) {
    if (count > 1) {
      pushIssue({
        code: 'E2',
        severity: 'error',
        category: 'relationship',
        memberId: childId,
        message: `存在 ${count} 条父亲关系`,
        detail: '同一成员只能有一条直接父亲关系。',
        suggestion: '请核对并删除多余父亲关系。',
      })
    }
  }
  for (const [childId, count] of motherCount) {
    if (count > 1) {
      pushIssue({
        code: 'E3',
        severity: 'error',
        category: 'relationship',
        memberId: childId,
        message: `存在 ${count} 条母亲关系`,
        detail: '同一成员只能有一条直接母亲关系。',
        suggestion: '请核对并删除多余母亲关系。',
      })
    }
  }

  // ── E5：关系类型与目标成员性别不一致 ─────────────────────
  const expectedGender = {
    [RelationType.FATHER]: 'male',
    [RelationType.MOTHER]: 'female',
    [RelationType.SON]: 'male',
    [RelationType.DAUGHTER]: 'female',
    [RelationType.ADOPTED_SON]: 'male',
    [RelationType.ADOPTED_DAUGHTER]: 'female',
    [RelationType.ELDER_BROTHER]: 'male',
    [RelationType.YOUNGER_BROTHER]: 'male',
    [RelationType.ELDER_SISTER]: 'female',
    [RelationType.YOUNGER_SISTER]: 'female',
  }

  for (const r of relationships) {
    const target = memberMap.get(r.relatedId)
    const expect = expectedGender[r.relationType]
    if (!target || !expect || !target.gender) continue
    if (target.gender !== expect) {
      pushIssue({
        code: 'E5',
        severity: 'error',
        category: 'relationship',
        memberId: r.memberId,
        relatedMemberId: r.relatedId,
        relationId: r.id,
        message: `关系类型与性别不一致：${memberName(r.relatedId)}(${target.gender === 'female' ? '女' : '男'})`,
        detail: `当前关系类型为 ${r.relationType}。`,
        suggestion: '请在「婚姻与关系」中删除该关系，再通过「添加父母 / 子女」重新建立。',
      })
    }
  }

  // ── E6：互斥关系冲突（同一对成员有多个互斥关系） ─────────
  const pairTypeMap = new Map()
  for (const r of relationships) {
    if (!memberMap.has(r.memberId) || !memberMap.has(r.relatedId)) continue
    const key = `${r.memberId}->${r.relatedId}`
    if (!pairTypeMap.has(key)) pairTypeMap.set(key, new Set())
    pairTypeMap.get(key).add(r.relationType)
  }

  for (const [pairKey, typeSet] of pairTypeMap) {
    const types = [...typeSet]
    if (types.length <= 1) continue

    const hasBothParents = types.includes(RelationType.FATHER) && types.includes(RelationType.MOTHER)
    const childLike = types.filter(t => t === RelationType.SON || t === RelationType.DAUGHTER || t === RelationType.ADOPTED_SON || t === RelationType.ADOPTED_DAUGHTER)
    const spouseLike = types.filter(t => UNION_TYPES.has(t))
    const hasChildConflict = new Set(childLike).size > 1
    const hasSpouseConflict = new Set(spouseLike).size > 1

    if (!hasBothParents && !hasChildConflict && !hasSpouseConflict) continue

    const [fromId, toId] = pairKey.split('->')
    pushIssue({
      code: 'E6',
      severity: 'error',
      category: 'relationship',
      memberId: fromId,
      relatedMemberId: toId,
      message: `互斥关系冲突：${memberName(fromId)} -> ${memberName(toId)}`,
      detail: `冲突类型：${types.join('、')}`,
      suggestion: '请保留真实关系，删除冲突关系。',
    })
  }

  // ── W1：无任何关系的孤立成员 ─────────────────────────────
  const inAnyRel = new Set()
  for (const r of relationships) {
    inAnyRel.add(r.memberId)
    inAnyRel.add(r.relatedId)
  }
  for (const m of members) {
    if (!inAnyRel.has(m.id)) {
      pushIssue({
        code: 'W1',
        severity: 'warning',
        category: 'relationship',
        memberId: m.id,
        message: '无任何关系',
        detail: '该成员未与任何成员建立关系。',
        suggestion: '可补充父母、子女或配偶关系，以便关系推导。',
      })
    }
  }
}
