/**
 * 兄弟姐妹 → 父母树链接（域规则）。
 * 兄弟关系落库后，把双方挂到相同父母节点上。
 */
import { ACTIVE_SPOUSE_TYPES, Gender, PARENT_FIRST_TYPES, RelationType, SIBLING_TYPES } from '../config/relationTypes'

/**
 * 收集成员已有的父母 id（兼容 child→parent / parent→child 两种落库方向）。
 */
export function listParentIds(memberId, relationships, memberMap) {
  const ids = new Set()
  for (const r of relationships) {
    if (r.memberId === memberId && (r.relationType === RelationType.FATHER || r.relationType === RelationType.MOTHER)) {
      ids.add(r.relatedId)
      continue
    }
    if (r.relatedId === memberId && PARENT_FIRST_TYPES.has(r.relationType)) {
      const parent = memberMap.get(r.memberId)
      if (parent) ids.add(parent.id)
    }
  }
  return [...ids]
}

/** 父母及其存续配偶一并视为「应挂载的父辈」，避免示例数据只记父→子时漏掉母亲 */
export function expandParentsWithSpouses(parentIds, relationships) {
  const set = new Set(parentIds)
  for (const pid of parentIds) {
    for (const r of relationships) {
      if (!ACTIVE_SPOUSE_TYPES.has(r.relationType)) continue
      if (r.memberId === pid) set.add(r.relatedId)
      else if (r.relatedId === pid) set.add(r.memberId)
    }
  }
  return [...set]
}

function hasParentChildLink(parentId, childId, relationships) {
  return relationships.some(r => {
    if (PARENT_FIRST_TYPES.has(r.relationType) && r.memberId === parentId && r.relatedId === childId) return true
    if (
      (r.relationType === RelationType.FATHER || r.relationType === RelationType.MOTHER) &&
      r.memberId === childId &&
      r.relatedId === parentId
    ) return true
    return false
  })
}

function childRelTypeFor(childGender) {
  return childGender === Gender.FEMALE ? RelationType.DAUGHTER : RelationType.SON
}

/**
 * 将兄弟姐妹挂到同一父母下，保证进入族谱树布局并画出亲子连线。
 * 返回新写入的亲子边数量。
 *
 * @param {{
 *   relationships: Array,
 *   memberMap: Map,
 *   addParentChild: (parentId, childId, relationType) => void
 * }} ctx
 */
export function syncSiblingOntoParents(memberId, relatedId, ctx) {
  const { relationships, memberMap, addParentChild } = ctx
  const parentsA = expandParentsWithSpouses(
    listParentIds(memberId, relationships, memberMap),
    relationships,
  )
  const parentsB = expandParentsWithSpouses(
    listParentIds(relatedId, relationships, memberMap),
    relationships,
  )
  if (parentsA.length === 0 && parentsB.length === 0) return 0

  let added = 0
  const childA = memberMap.get(memberId)
  const childB = memberMap.get(relatedId)

  for (const parentId of parentsA) {
    if (!hasParentChildLink(parentId, relatedId, relationships)) {
      addParentChild(parentId, relatedId, childRelTypeFor(childB?.gender))
      added += 1
    }
  }
  for (const parentId of parentsB) {
    if (!hasParentChildLink(parentId, memberId, relationships)) {
      addParentChild(parentId, memberId, childRelTypeFor(childA?.gender))
      added += 1
    }
  }
  return added
}

/**
 * 遍历全部直接同辈边，补齐缺失的亲子挂载（用于加载/导入后的树修复）。
 */
export function repairAllSiblingTreeLinks(relationships, memberMap, addParentChild) {
  let total = 0
  const siblingRels = relationships.filter(r => SIBLING_TYPES.has(r.relationType))
  for (const r of siblingRels) {
    total += syncSiblingOntoParents(r.memberId, r.relatedId, {
      relationships,
      memberMap,
      addParentChild,
    })
  }
  return total
}
