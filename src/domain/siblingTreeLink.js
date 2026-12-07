/**
 * 兄弟姐妹 → 父母树链接（域规则）。
 * 兄弟关系落库后，把双方挂到相同父母节点上。
 */
import { ACTIVE_SPOUSE_TYPES, CHILD_TYPES, RelationType } from '../config/relationTypes'
import { attrsOf, findParentChildRelation } from './unionAttrs'

/** 收集成员已有的父母 id（有亲子边的一方，不含只在 otherParentId 中出现的外来配偶） */
export function listParentIds(memberId, relationships) {
  const ids = new Set()
  for (const r of relationships) {
    if (r.relatedId === memberId && CHILD_TYPES.has(r.relationType)) ids.add(r.memberId)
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
  return findParentChildRelation(parentId, childId, relationships) != null
}

/**
 * 把 source 的父母挂给 target。
 *  - source 的亲子边已标注另一方（attrs.otherParentId）时：沿用同一对父母，
 *    外来另一方不写镜像边；
 *  - 否则退回旧规则：父母及其存续配偶一并挂载。
 * 返回新写入的亲子边数量。
 */
function attachParentsTo(sourceId, targetId, ctx) {
  const { relationships, memberMap, addParentChild } = ctx
  const directParents = listParentIds(sourceId, relationships)
  const edges = directParents.map(pid => ({ pid, edge: findParentChildRelation(pid, sourceId, relationships) }))
  const hasInfo = edges.some(({ edge }) => edge && 'otherParentId' in attrsOf(edge))

  let added = 0
  if (!hasInfo) {
    for (const parentId of expandParentsWithSpouses(directParents, relationships)) {
      if (!hasParentChildLink(parentId, targetId, relationships)) {
        addParentChild(parentId, targetId, RelationType.CHILD)
        added += 1
      }
    }
    return added
  }

  for (const { pid, edge } of edges) {
    const attrs = attrsOf(edge)
    const hasOther = 'otherParentId' in attrs
    if (!hasParentChildLink(pid, targetId, relationships)) {
      addParentChild(pid, targetId, RelationType.CHILD, hasOther ? { otherParentId: attrs.otherParentId } : {})
      added += 1
    }
    const otherId = hasOther ? attrs.otherParentId : null
    if (otherId == null) continue
    const other = memberMap.get(otherId)
    if (!other) continue
    // 外来另一方不写镜像边：新边上的 attrs.otherParentId 已足以表达
    if (!other.isSpouseMember && !directParents.includes(otherId) && !hasParentChildLink(otherId, targetId, relationships)) {
      addParentChild(otherId, targetId, RelationType.CHILD, { otherParentId: pid })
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
 *   addParentChild: (parentId, childId, relationType, attrs?) => void
 * }} ctx
 */
export function syncSiblingOntoParents(memberId, relatedId, ctx) {
  const { relationships } = ctx
  // 先快照双方「原本是否有父母」，避免第一轮写入的边又被第二轮当作来源回灌
  const memberHadParents = listParentIds(memberId, relationships).length > 0
  const relatedHadParents = listParentIds(relatedId, relationships).length > 0

  let added = 0
  if (memberHadParents) added += attachParentsTo(memberId, relatedId, ctx)
  if (relatedHadParents) added += attachParentsTo(relatedId, memberId, ctx)
  return added
}
