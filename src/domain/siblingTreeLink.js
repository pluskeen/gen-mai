/**
 * 兄弟姐妹 → 父母树链接（域规则）。
 * 兄弟关系落库后，把双方挂到相同父母节点上。
 */
import { ACTIVE_SPOUSE_TYPES, Gender, PARENT_FIRST_TYPES, RelationType, SIBLING_TYPES } from '../config/relationTypes'
import { attrsOf, findParentChildRelation } from './unionAttrs'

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
 * 把 source 的父母挂给 target。
 *  - source 的亲子边已标注另一方（attrs.otherParentId）时：沿用同一对父母，
 *    外来另一方只记入其认领名单，不写镜像边；
 *  - 否则退回旧规则：父母及其存续配偶一并挂载。
 * 返回新写入的亲子边数量。
 */
function attachParentsTo(sourceId, targetId, ctx) {
  const { relationships, memberMap, addParentChild, claimChild } = ctx
  const target = memberMap.get(targetId)
  const targetRelType = childRelTypeFor(target?.gender)
  const directParents = listParentIds(sourceId, relationships, memberMap)
  const edges = directParents.map(pid => ({ pid, edge: findParentChildRelation(pid, sourceId, relationships) }))
  const hasInfo = edges.some(({ edge }) => edge && 'otherParentId' in attrsOf(edge))

  let added = 0
  if (!hasInfo) {
    for (const parentId of expandParentsWithSpouses(directParents, relationships)) {
      if (!hasParentChildLink(parentId, targetId, relationships)) {
        addParentChild(parentId, targetId, targetRelType)
        added += 1
      }
    }
    return added
  }

  for (const { pid, edge } of edges) {
    const attrs = attrsOf(edge)
    const hasOther = 'otherParentId' in attrs
    if (!hasParentChildLink(pid, targetId, relationships)) {
      addParentChild(pid, targetId, targetRelType, hasOther ? { otherParentId: attrs.otherParentId } : {})
      added += 1
    }
    const otherId = hasOther ? attrs.otherParentId : null
    if (otherId == null) continue
    const other = memberMap.get(otherId)
    if (!other) continue
    if (other.isSpouseMember) {
      claimChild?.(otherId, targetId)
    } else if (!directParents.includes(otherId) && !hasParentChildLink(otherId, targetId, relationships)) {
      addParentChild(otherId, targetId, targetRelType, { otherParentId: pid })
      added += 1
    }
  }
  return added
}

/**
 * 将兄弟姐妹挂到同一父母下，保证进入族谱树布局并画出亲子连线。
 * 返回新写入的亲子边数量。
 *
 * @param {{
 *   relationships: Array,
 *   memberMap: Map,
 *   addParentChild: (parentId, childId, relationType, attrs?) => void,
 *   claimChild?: (externalParentId, childId) => void
 * }} ctx
 */
export function syncSiblingOntoParents(memberId, relatedId, ctx) {
  const { relationships, memberMap } = ctx
  // 先快照双方「原本是否有父母」，避免第一轮写入的边又被第二轮当作来源回灌
  const memberHadParents = listParentIds(memberId, relationships, memberMap).length > 0
  const relatedHadParents = listParentIds(relatedId, relationships, memberMap).length > 0

  let added = 0
  if (memberHadParents) added += attachParentsTo(memberId, relatedId, ctx)
  if (relatedHadParents) added += attachParentsTo(relatedId, memberId, ctx)
  return added
}

/**
 * 遍历全部直接同辈边，补齐缺失的亲子挂载（用于加载/导入后的树修复）。
 */
export function repairAllSiblingTreeLinks(relationships, memberMap, addParentChild, claimChild) {
  let total = 0
  const siblingRels = relationships.filter(r => SIBLING_TYPES.has(r.relationType))
  for (const r of siblingRels) {
    total += syncSiblingOntoParents(r.memberId, r.relatedId, {
      relationships,
      memberMap,
      addParentChild,
      claimChild,
    })
  }
  return total
}
