import { ACTIVE_SPOUSE_TYPES, CHILD_TYPES, PARENT_FIRST_TYPES, RelationType } from '../config/relationTypes'


/**
 * @typedef {'error'|'warning'} IssueSeverity
 * @typedef {'name'|'relationship'|'date'|'cycle'} IssueCategory
 * @typedef {{
 *   id: string,
 *   code: string,
 *   severity: IssueSeverity,
 *   category: IssueCategory,
 *   memberId: string|number|null,
 *   relatedMemberId?: string|number|null,
 *   relationId?: string|number|null,
 *   memberName: string,
 *   message: string,
 *   detail?: string,
 *   suggestion?: string,
 * }} Issue
 * @returns {{ errors: Issue[], warnings: Issue[], issues: Issue[] }}
 */
export function validateFamilyData(members, relationships) {
  const errors = []
  const warnings = []

  const memberMap = new Map(members.map(m => [m.id, m]))
  const relationTypeSet = new Set(Object.values(RelationType))

  function issueId(parts) {
    return parts.map(p => String(p ?? '')).join('|')
  }

  function pushIssue({ code, severity, category, memberId = null, relatedMemberId = null, relationId = null, message, detail, suggestion }) {
    const mName = memberName(memberId)
    const issue = {
      id: issueId([code, memberId, relatedMemberId, relationId, message]),
      code,
      severity,
      category,
      memberId,
      relatedMemberId,
      relationId,
      memberName: mName,
      message,
      detail,
      suggestion,
    }
    if (severity === 'error') errors.push(issue)
    else warnings.push(issue)
  }

  function memberName(id) {
    return memberMap.get(id)?.name ?? id ?? '未知'
  }

  // ── N1/N2/N3：姓名为空、过短、重复 ─────────────────────
  const normalizedNameMap = new Map()
  for (const m of members) {
    const name = String(m.name ?? '').trim()
    const normalized = name.toLowerCase()

    if (!name) {
      pushIssue({
        code: 'N1',
        severity: 'error',
        category: 'name',
        memberId: m.id,
        message: '成员姓名为空',
        detail: '空姓名会影响成员定位、检索和导出展示。',
        suggestion: '请在成员编辑面板中补充真实姓名。',
      })
    } else if (name.length < 2) {
      pushIssue({
        code: 'N2',
        severity: 'warning',
        category: 'name',
        memberId: m.id,
        message: `姓名过短（${name}）`,
        detail: '过短姓名会降低搜索准确率，容易误判重名。',
        suggestion: '建议补全姓名，必要时加上辈分字。',
      })
    }

    if (!normalizedNameMap.has(normalized)) normalizedNameMap.set(normalized, [])
    normalizedNameMap.get(normalized).push(m)
  }

  for (const [normalized, dupMembers] of normalizedNameMap) {
    if (!normalized || dupMembers.length <= 1) continue
    const dupNames = dupMembers.map(m => memberName(m.id)).join('、')
    for (const m of dupMembers) {
      pushIssue({
        code: 'N3',
        severity: 'warning',
        category: 'name',
        memberId: m.id,
        message: `疑似重名（${memberName(m.id)}）`,
        detail: `同名成员：${dupNames}`,
        suggestion: '可在姓名中补充字辈、排行或备注进行区分。',
      })
    }
  }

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

  // ── E1：同一人存在多段存续婚姻 ───────────────────────────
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
        detail: '同一成员只能有一段存续婚姻关系。',
        suggestion: '请将历史婚姻改为“前配偶”或删除重复婚姻关系。',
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
        suggestion: '请在关系管理中调整为匹配性别的关系类型。',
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
    const spouseLike = types.filter(t => t === RelationType.SPOUSE || t === RelationType.REMARRIED || t === RelationType.DIVORCED)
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

  // ── E4：亲子关系构成环路（仅 CHILD_TYPES，DFS） ──────────
  const childToParents = new Map() // childId -> Set<parentId>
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
    if (!childToParents.has(childId)) childToParents.set(childId, new Set())
    childToParents.get(childId).add(parentId)
  }

  const visited  = new Set()
  const onStack  = new Set()
  const reported = new Set()

  function dfs(id) {
    if (onStack.has(id)) return true   // 发现环
    if (visited.has(id)) return false
    visited.add(id)
    onStack.add(id)
    const parents = childToParents.get(id) ?? []
    for (const parentId of parents) {
      if (dfs(parentId) && !reported.has(id)) {
        reported.add(id)
        pushIssue({
          code: 'E4',
          severity: 'error',
          category: 'cycle',
          memberId: id,
          message: '亲子关系存在环路',
          detail: '检测到成员出现在自己的祖先路径中。',
          suggestion: '请检查该成员及其直系关系，删除导致回路的关系。',
        })
      }
    }
    onStack.delete(id)
    return false
  }

  for (const m of members) {
    if (!visited.has(m.id)) dfs(m.id)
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

  return { errors, warnings, issues: [...errors, ...warnings] }
}
