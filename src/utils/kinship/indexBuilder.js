import { ACTIVE_SPOUSE_TYPES, ADOPTED_TYPES, CHILD_TYPES, RelationType, UNION_TYPES } from '../../config/relationTypes.js'
import { attrsOf, parentChildOf } from '../../domain/unionAttrs.js'
import { pairKey } from './stepFamily.js'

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
 * 父 / 母按父辈成员的性别归位；同一位置已有人时不覆盖。
 */
export function buildParentsByChildId(relationships, memberById) {
  const map = new Map()
  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType)) continue
    const gender = memberById.get(r.memberId)?.gender
    if (gender !== 'male' && gender !== 'female') continue
    if (!map.has(r.relatedId)) map.set(r.relatedId, { father: null, mother: null, adoptiveFather: null, adoptiveMother: null })
    const entry = map.get(r.relatedId)
    const adopted = ADOPTED_TYPES.has(r.relationType)
    const slot = gender === 'male'
      ? (adopted ? 'adoptiveFather' : 'father')
      : (adopted ? 'adoptiveMother' : 'mother')
    if (!entry[slot]) entry[slot] = r.memberId
  }
  return map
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
    if (!CHILD_TYPES.has(r.relationType)) continue
    addChild(r.memberId, r.relatedId, ADOPTED_TYPES.has(r.relationType))
  }

  return map
}

/**
 * Map<memberId, Array<{ spouseId, relationType, isActive, isDivorced, isPartner }>>
 * 配偶列表，包含婚姻状态；非婚伴侣也在其中（isPartner=true，不算存续婚姻）。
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
      isPartner: relationType === RelationType.PARTNER,
    })
  }

  for (const r of relationships) {
    if (!UNION_TYPES.has(r.relationType)) continue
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
 * 直接同辈边（sibling，attrs.elderId 指明年长一方），不依赖共同父母记录，双向登记。
 * isElder 表示 siblingId 是否年长于 memberId；长幼不详时为 null。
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
    if (r.relationType !== RelationType.SIBLING) continue
    const elderId = attrsOf(r).elderId
    const relatedIsElder = elderId === r.relatedId ? true : elderId === r.memberId ? false : null
    add(r.memberId, r.relatedId, relatedIsElder)
    add(r.relatedId, r.memberId, relatedIsElder == null ? null : !relatedIsElder)
  }

  return map
}

/** Set<id>：在图谱中有"作为子女"记录（亲子边 relatedId）的成员 id */
export function buildChildMemberIds(relationships) {
  const set = new Set()
  for (const r of relationships) {
    if (CHILD_TYPES.has(r.relationType)) set.add(r.relatedId)
  }
  return set
}


/** Map<pairKey, rel>：两人之间的结合边（婚姻 / 伴侣），带 attrs.kind / orderBy */
export function buildUnionByPair(relationships) {
  const map = new Map()
  for (const r of relationships) {
    if (!UNION_TYPES.has(r.relationType)) continue
    const key = pairKey(r.memberId, r.relatedId)
    if (!map.has(key)) map.set(key, { ...r, attrs: attrsOf(r) })
  }
  return map
}

/**
 * Map<childId, Array<{ parentId, childId, adopted, hasOther, otherParentId }>>
 * 亲子边附加信息：hasOther=false 表示另一方尚未确认（旧数据）。
 */
export function buildParentLinksByChild(relationships) {
  const map = new Map()
  for (const r of relationships) {
    const pc = parentChildOf(r)
    if (!pc) continue
    const attrs = attrsOf(r)
    if (!map.has(pc.childId)) map.set(pc.childId, [])
    map.get(pc.childId).push({
      parentId: pc.parentId,
      childId: pc.childId,
      adopted: ADOPTED_TYPES.has(r.relationType),
      hasOther: 'otherParentId' in attrs,
      otherParentId: attrs.otherParentId ?? null,
      legitimacy: attrs.legitimacy ?? null,
    })
  }
  return map
}

/**
 * 把 attrs.otherParentId 指明的另一方亲生/养父母补进空缺的父/母位，
 * 这样外来配偶（只在 otherParentId 中出现、没有亲子边）也能作为父母被血亲 BFS 走到。
 * 已有亲子边的位置不覆盖。
 */
export function overlayOtherParents(parentsByChildId, parentLinksByChild, memberById, childrenByParentId = null) {
  for (const [childId, links] of parentLinksByChild) {
    for (const link of links) {
      if (!link.hasOther || link.otherParentId == null || link.otherParentId === childId) continue
      const other = memberById.get(link.otherParentId)
      if (!other) continue
      let entry = parentsByChildId.get(childId)
      if (!entry) {
        entry = { father: null, mother: null, adoptiveFather: null, adoptiveMother: null }
        parentsByChildId.set(childId, entry)
      }
      const slot = other.gender === 'male'
        ? (link.adopted ? 'adoptiveFather' : 'father')
        : other.gender === 'female'
          ? (link.adopted ? 'adoptiveMother' : 'mother')
          : null
      if (slot && !entry[slot]) entry[slot] = other.id
      // 外来的另一方没有亲子边，也要作为父母登记其子女（同母异父的兄弟姐妹才走得通）
      if (childrenByParentId && other.isSpouseMember) {
        const child = memberById.get(childId)
        if (child) {
          if (!childrenByParentId.has(other.id)) childrenByParentId.set(other.id, [])
          const list = childrenByParentId.get(other.id)
          if (!list.some(c => c.memberId === childId)) {
            list.push({ memberId: childId, gender: child.gender, birthDate: child.birthDate ?? null, isAdopted: link.adopted })
          }
        }
      }
    }
  }
  return parentsByChildId
}

export function buildIndexes(members, relationships) {
  const memberById = buildMemberById(members)
  const spousesByMemberId = buildSpousesByMemberId(relationships)
  const parentsByChildId = buildParentsByChildId(relationships, memberById)
  const parentLinksByChild = buildParentLinksByChild(relationships)
  const unionByPair = buildUnionByPair(relationships)
  const childrenByParentId = buildChildrenByParentId(relationships, memberById)
  overlayOtherParents(parentsByChildId, parentLinksByChild, memberById, childrenByParentId)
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
    parentLinksByChild,
    unionByPair,
  }
}
