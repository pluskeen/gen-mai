import { ACTIVE_SPOUSE_TYPES, CHILD_TYPES, RelationType, UNION_TYPES } from '../../config/relationTypes'
import { isMonogamy } from '../../domain/marriageRules'
import { attrsOf, parentChildOf } from '../../domain/unionAttrs'

/** 关系结构：R0/R0T、E0–E3/E6、W1 */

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
          detail: '另一方成员被删除后，子女归属仍指向该成员；可通过操作历史回滚，或改选另一方。',
          suggestion: '请在操作历史中恢复删除前状态，或在「子女归属」中重新选择另一方 / 标为不详。',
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
        detail: '未确认另一方父/母时，亲属称谓（如继母、继父、同父异母）无法准确推导。',
        suggestion: '请在「子女归属」中为该子女选择另一方，或标记为不详。',
      })
    }
  }

  // ── W8–W10：单宗族模型（docs/clan-model.md）只报 warning，不阻断同步 ──
  // 不变量按「正常新建与编辑后的数据」要求；旧谱里可能已有双主线或外来配偶带血亲，
  // 只提示在数据健康中心，不拦导入、同步、导出。
  const clanIdSet = new Set(members.filter((m) => !m.isSpouseMember).map((m) => m.id))
  const isSpouse = (id) => Boolean(memberMap.get(id)?.isSpouseMember)

  for (const r of relationships) {
    // W8：外来配偶直接持有亲子边 / 兄弟姐妹边
    if (CHILD_TYPES.has(r.relationType) || r.relationType === RelationType.SIBLING) {
      if (isSpouse(r.memberId)) {
        pushIssue({
          code: 'W8',
          severity: 'warning',
          category: 'relationship',
          memberId: r.memberId,
          relatedMemberId: r.relatedId,
          relationId: r.id,
          message: `外来配偶「${memberName(r.memberId)}」带有${CHILD_TYPES.has(r.relationType) ? '直接亲子' : '兄弟姐妹'}关系`,
          detail: '单宗族模型下外来配偶不持有亲子 / 兄弟姐妹边，子女关系应记在本谱族人的亲子边 attrs.otherParentId 上。',
          suggestion: '若是旧数据可不处理；如需规范化，请改从本谱族人一侧维护关系。',
        })
      }
      continue
    }

    // W9：一段结合两端都是本谱族人
    if (UNION_TYPES.has(r.relationType)) {
      if (clanIdSet.has(r.memberId) && clanIdSet.has(r.relatedId)) {
        pushIssue({
          code: 'W9',
          severity: 'warning',
          category: 'relationship',
          memberId: r.memberId,
          relatedMemberId: r.relatedId,
          relationId: r.id,
          message: `「${memberName(r.memberId)}」与「${memberName(r.relatedId)}」双方都是本谱族人`,
          detail: '单宗族模型下每段婚姻 / 伴侣关系只应有一方是本谱族人，另一方是外来配偶。',
          suggestion: '旧数据可不处理；若要按配偶血缘建谱，建议新建族谱。',
        })
      }
    }
  }

  // W10：外来配偶参与多段结合
  const unionCountBySpouse = new Map()
  for (const r of relationships) {
    if (!UNION_TYPES.has(r.relationType)) continue
    for (const id of new Set([r.memberId, r.relatedId])) {
      if (!isSpouse(id)) continue
      unionCountBySpouse.set(id, (unionCountBySpouse.get(id) ?? 0) + 1)
    }
  }
  for (const [id, count] of unionCountBySpouse) {
    if (count <= 1) continue
    pushIssue({
      code: 'W10',
      severity: 'warning',
      category: 'relationship',
      memberId: id,
      message: `外来配偶「${memberName(id)}」参与了 ${count} 段结合`,
      detail: '单宗族模型下外来配偶只与本谱的一位族人结合，不能作为多段婚姻的共享配偶。',
      suggestion: '旧数据可不处理；请核对是否把本谱族人误标成了外来配偶。',
    })
  }

  // ── E0：重复关系（同向同类型） ──────────────────────────
  // 一组重复关系只报一条：对组内每条都报会让「N 个错误」虚高（同一处问题被数成 N 个），
  // 且邀请清单 / 健康中心里出现多条一模一样的行。定位仍指向组内第一条关系。
  const relDupMap = new Map()
  for (const r of relationships) {
    const key = `${r.memberId}->${r.relatedId}::${r.relationType}`
    if (!relDupMap.has(key)) relDupMap.set(key, [])
    relDupMap.get(key).push(r)
  }
  for (const list of relDupMap.values()) {
    if (list.length <= 1) continue
    const r = list[0]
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

  // ── E2/E3：同一人有两位或以上亲生（或领养）父亲 / 母亲 ────
  const parentCount = new Map() // childId -> Map<`${gender}|${relationType}`, count>
  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType)) continue
    const gender = memberMap.get(r.memberId)?.gender
    if (gender !== 'male' && gender !== 'female') continue
    if (!parentCount.has(r.relatedId)) parentCount.set(r.relatedId, new Map())
    const slots = parentCount.get(r.relatedId)
    const slot = `${gender}|${r.relationType}`
    slots.set(slot, (slots.get(slot) ?? 0) + 1)
  }

  for (const [childId, slots] of parentCount) {
    for (const [slot, count] of slots) {
      if (count <= 1) continue
      const isFather = slot.startsWith('male|')
      pushIssue({
        code: isFather ? 'E2' : 'E3',
        severity: 'error',
        category: 'relationship',
        memberId: childId,
        message: `存在 ${count} 条${isFather ? '父亲' : '母亲'}关系`,
        detail: `同一成员只能有一条直接${isFather ? '父亲' : '母亲'}关系。`,
        suggestion: `请核对并删除多余${isFather ? '父亲' : '母亲'}关系。`,
      })
    }
  }

  // ── E6：互斥关系冲突（同一对成员既是亲生又是领养 / 有多种结合关系 / 亲子又是配偶或同辈） ──
  const pairTypeMap = new Map()
  for (const r of relationships) {
    if (!memberMap.has(r.memberId) || !memberMap.has(r.relatedId)) continue
    const [a, b] = String(r.memberId) < String(r.relatedId) ? [r.memberId, r.relatedId] : [r.relatedId, r.memberId]
    const key = `${a}->${b}`
    if (!pairTypeMap.has(key)) pairTypeMap.set(key, { fromId: a, toId: b, types: new Set() })
    pairTypeMap.get(key).types.add(r.relationType)
  }

  for (const { fromId, toId, types: typeSet } of pairTypeMap.values()) {
    const types = [...typeSet]
    if (types.length <= 1) continue

    const parentLike = types.filter(t => CHILD_TYPES.has(t))
    const unionLike = types.filter(t => UNION_TYPES.has(t))
    const hasSibling = types.includes(RelationType.SIBLING)
    const conflict =
      parentLike.length > 1 ||
      unionLike.length > 1 ||
      (parentLike.length > 0 && (unionLike.length > 0 || hasSibling)) ||
      (unionLike.length > 0 && hasSibling)
    if (!conflict) continue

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
