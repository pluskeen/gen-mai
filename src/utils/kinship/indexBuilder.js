import { ACTIVE_SPOUSE_TYPES, ADOPTED_TYPES, RelationType, SIBLING_TYPES, SPOUSE_TYPES } from '../../config/relationTypes.js'

/**
 * 预处理索引模块
 * 只做事实归档，不生成称呼。所有索引均从原始 members / relationships 数组构建。
 */

/** Map<id, member> */
export function buildMemberById(members) {
  const map = new Map()
  for (const m of members) map.set(m.id, m)
  return map
}

/**
 * Map<childId, { father, mother, adoptiveFather, adoptiveMother }>
 * 兼容正向（memberId=子, relatedId=父）和反向（memberId=父, relatedId=子）两种落库方向。
 */
export function buildParentsByChildId(relationships) {
  const map = new Map()

  const ensure = (id) => {
    if (!map.has(id)) map.set(id, { father: null, mother: null, adoptiveFather: null, adoptiveMother: null })
    return map.get(id)
  }

  for (const r of relationships) {
    const { memberId, relatedId, relationType } = r

    // 正向：memberId 是子辈，relatedId 是父辈
    if (relationType === RelationType.FATHER) {
      ensure(memberId).father = relatedId
    } else if (relationType === RelationType.MOTHER) {
      ensure(memberId).mother = relatedId
    }
    // 反向：memberId 是父辈，relatedId 是子辈
    else if (relationType === RelationType.SON || relationType === RelationType.DAUGHTER) {
      const entry = ensure(relatedId)
      // 此处暂记 parentId，由 resolveParentsByChildId 结合 gender 推断父/母
      entry._parentIds = entry._parentIds ?? []
      if (!entry._parentIds.includes(memberId)) entry._parentIds.push(memberId)
    } else if (relationType === RelationType.ADOPTED_SON || relationType === RelationType.ADOPTED_DAUGHTER) {
      const entry = ensure(relatedId)
      entry._adoptiveParentIds = entry._adoptiveParentIds ?? []
      if (!entry._adoptiveParentIds.includes(memberId)) entry._adoptiveParentIds.push(memberId)
    }
  }

  return map
}

/**
 * 在 buildParentsByChildId 之后，用 memberById 将 _parentIds 解析为 father/mother。
 * 合并正向和反向采集的结果。
 */
export function resolveParentsByChildId(parentsByChildId, memberById) {
  for (const [, entry] of parentsByChildId) {
    if (entry._parentIds) {
      for (const pid of entry._parentIds) {
        const p = memberById.get(pid)
        if (!p) continue
        if (p.gender === 'male' && !entry.father) entry.father = pid
        else if (p.gender === 'female' && !entry.mother) entry.mother = pid
      }
      delete entry._parentIds
    }
    if (entry._adoptiveParentIds) {
      for (const pid of entry._adoptiveParentIds) {
        const p = memberById.get(pid)
        if (!p) continue
        if (p.gender === 'male' && !entry.adoptiveFather) entry.adoptiveFather = pid
        else if (p.gender === 'female' && !entry.adoptiveMother) entry.adoptiveMother = pid
      }
      delete entry._adoptiveParentIds
    }
  }
  return parentsByChildId
}

/**
 * Map<parentId, Array<{ memberId, gender, birthDate, isAdopted }>>
 * 子女列表，保留亲生/领养标记。
 */
export function buildChildrenByParentId(relationships, memberById) {
  const map = new Map()

  const addChild = (parentId, childId, isAdopted) => {
    if (!map.has(parentId)) map.set(parentId, [])
    const child = memberById.get(childId)
    if (!child) return
    const list = map.get(parentId)
    if (list.some(c => c.memberId === childId)) return
    list.push({ memberId: childId, gender: child.gender, birthDate: child.birthDate ?? null, isAdopted })
  }

  for (const r of relationships) {
    const { memberId, relatedId, relationType } = r
    const isAdopted = ADOPTED_TYPES.has(relationType)

    if (relationType === RelationType.SON || relationType === RelationType.DAUGHTER || isAdopted) {
      // 正向：memberId 是父辈
      addChild(memberId, relatedId, isAdopted)
    } else if (relationType === RelationType.FATHER || relationType === RelationType.MOTHER) {
      // 反向：relatedId 是父辈
      addChild(relatedId, memberId, false)
    }
  }

  return map
}

/**
 * Map<memberId, Array<{ spouseId, relationType, isActive, isDivorced }>>
 * 配偶列表，包含婚姻状态。
 */
export function buildSpousesByMemberId(relationships) {
  const map = new Map()

  const add = (selfId, spouseId, relationType) => {
    if (!map.has(selfId)) map.set(selfId, [])
    const list = map.get(selfId)
    if (list.some(s => s.spouseId === spouseId)) return
    list.push({
      spouseId,
      relationType,
      isActive: ACTIVE_SPOUSE_TYPES.has(relationType),
      isDivorced: relationType === RelationType.DIVORCED,
    })
  }

  for (const r of relationships) {
    if (!SPOUSE_TYPES.has(r.relationType)) continue
    add(r.memberId, r.relatedId, r.relationType)
    add(r.relatedId, r.memberId, r.relationType)
  }

  return map
}

/** Map<memberId, spouseId[]> — 仅存续婚姻 */
export function buildActiveSpousesByMemberId(spousesByMemberId) {
  const map = new Map()
  for (const [id, list] of spousesByMemberId) {
    const active = list.filter(s => s.isActive).map(s => s.spouseId)
    if (active.length) map.set(id, active)
  }
  return map
}

/** Map<memberId, spouseId[]> — 仅已离婚 */
export function buildDivorcedSpousesByMemberId(spousesByMemberId) {
  const map = new Map()
  for (const [id, list] of spousesByMemberId) {
    const divorced = list.filter(s => s.isDivorced).map(s => s.spouseId)
    if (divorced.length) map.set(id, divorced)
  }
  return map
}

/**
 * 同一锚点下可按出生日期排序的同辈集合。
 * Map<anchorParentId, Array<memberId>> — 按 birthDate 升序（null 排最后）
 */
export function buildBirthSortableSiblings(childrenByParentId) {
  const map = new Map()
  for (const [parentId, children] of childrenByParentId) {
    const sorted = [...children].sort((a, b) => {
      if (!a.birthDate && !b.birthDate) return 0
      if (!a.birthDate) return 1
      if (!b.birthDate) return -1
      return a.birthDate < b.birthDate ? -1 : a.birthDate > b.birthDate ? 1 : 0
    })
    map.set(parentId, sorted.map(c => c.memberId))
  }
  return map
}

/**
 * Map<memberId, Array<{ siblingId, isElder }>>
 * 直接同辈边（ELDER_BROTHER/YOUNGER_BROTHER/ELDER_SISTER/YOUNGER_SISTER），
 * 不依赖共同父母记录，双向登记。isElder 表示 siblingId 是否年长于 memberId。
 */
export function buildSiblingEdgesByMemberId(relationships) {
  const map = new Map()

  const add = (selfId, siblingId, isElder) => {
    if (!map.has(selfId)) map.set(selfId, [])
    const list = map.get(selfId)
    if (list.some(s => s.siblingId === siblingId)) return
    list.push({ siblingId, isElder })
  }

  for (const r of relationships) {
    if (!SIBLING_TYPES.has(r.relationType)) continue
    // relationType 描述 relatedId 相对 memberId 的关系（如 ELDER_BROTHER = relatedId 是 memberId 的哥哥）
    const relatedIsElder = r.relationType === RelationType.ELDER_BROTHER || r.relationType === RelationType.ELDER_SISTER
    add(r.memberId, r.relatedId, relatedIsElder)
    add(r.relatedId, r.memberId, !relatedIsElder)
  }

  return map
}

/**
 * Set<id>：在图谱中有"作为子女"记录的成员 id。
 * 直接从原始 relationships 计算，不依赖 parentsByChildId 的解析结果。
 *
 * 判定规则：
 *   child-first：memberId=子, relationType ∈ {FATHER, MOTHER}
 *   parent-first：relatedId=子, relationType ∈ {SON, DAUGHTER, ADOPTED_*}
 */
export function buildChildMemberIds(relationships) {
  const set = new Set()
  for (const r of relationships) {
    if (r.relationType === RelationType.FATHER || r.relationType === RelationType.MOTHER) {
      set.add(r.memberId)
    } else if (
      r.relationType === RelationType.SON ||
      r.relationType === RelationType.DAUGHTER ||
      ADOPTED_TYPES.has(r.relationType)
    ) {
      set.add(r.relatedId)
    }
  }
  return set
}


export function buildIndexes(members, relationships) {
  const memberById = buildMemberById(members)
  const spousesByMemberId = buildSpousesByMemberId(relationships)
  const rawParents = buildParentsByChildId(relationships)
  const parentsByChildId = resolveParentsByChildId(rawParents, memberById)
  const childrenByParentId = buildChildrenByParentId(relationships, memberById)
  const activeSpousesByMemberId = buildActiveSpousesByMemberId(spousesByMemberId)
  const divorcedSpousesByMemberId = buildDivorcedSpousesByMemberId(spousesByMemberId)
  const birthSortableSiblings = buildBirthSortableSiblings(childrenByParentId)
  const childMemberIds = buildChildMemberIds(relationships)
  const siblingEdgesByMemberId = buildSiblingEdgesByMemberId(relationships)

  return {
    memberById,
    parentsByChildId,
    childrenByParentId,
    spousesByMemberId,
    activeSpousesByMemberId,
    divorcedSpousesByMemberId,
    birthSortableSiblings,
    childMemberIds,
    siblingEdgesByMemberId,
  }
}
