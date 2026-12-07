/**
 * 家庭面板的子女分组：按「这位子女属于哪段结合」归类。
 *
 * 归类依据是锚点（父/母本人）到子女的亲子边上的 attrs.otherParentId：
 *   otherParentId = 某段结合的另一方   -> 归入该段结合
 *   otherParentId = null              -> 另一方不详
 *   没有 otherParentId 字段            -> 归属未确认
 */
import { CHILD_TYPES, ADOPTED_TYPES, RelationType } from '../config/relationTypes'
import { attrsOf, findParentChildRelation } from './unionAttrs'

/**
 * @param {string|number} anchorId 锚点成员 id（父或母）
 * @param {Array} relationships
 * @param {Map} memberMap id -> 成员
 * @param {Array<{ spouseId: string|number }>} unions 锚点的婚姻 / 伴侣列表（已按婚序排好）
 * @returns {{ byUnion: Map<string|number, Array>, unknown: Array, unconfirmed: Array }}
 *   每个子女项为 { id, name, gender, relationId, isAdopted }
 */
export function groupChildrenByUnion(anchorId, relationships, memberMap, unions) {
  const unionIds = new Set(unions.map(u => u.spouseId))
  const byUnion = new Map(unions.map(u => [u.spouseId, []]))
  const unknown = []
  const unconfirmed = []
  const seen = new Set()

  for (const r of relationships) {
    if (r.memberId !== anchorId || !CHILD_TYPES.has(r.relationType)) continue
    if (seen.has(r.relatedId)) continue
    const child = memberMap.get(r.relatedId)
    if (!child) continue
    seen.add(r.relatedId)

    const item = {
      id: child.id,
      name: child.name,
      gender: child.gender,
      relationId: r.id,
      isAdopted: ADOPTED_TYPES.has(r.relationType),
    }
    const attrs = attrsOf(r)
    if (!('otherParentId' in attrs)) {
      unconfirmed.push(item)
    } else if (attrs.otherParentId == null) {
      unknown.push(item)
    } else if (unionIds.has(attrs.otherParentId)) {
      byUnion.get(attrs.otherParentId).push(item)
    } else {
      // 另一方不在当前婚姻记录里（如已被删除），按未确认处理
      unconfirmed.push(item)
    }
  }

  return { byUnion, unknown, unconfirmed }
}

/**
 * 为「归属未确认」的子女设置另一方，返回要执行的写库操作（纯函数，便于测试）。
 *   - 锚点到子女的亲子边：写入 attrs.otherParentId（null 表示不详）
 *   - 另一方是族内成员：补写其到子女的亲子边（若没有）；若已有但未标另一方，则补上锚点
 *     已标了别的另一方的镜像边不动，避免把一个孩子记到两段婚姻下
 *   - 另一方是外来配偶：不写镜像边，亲子边上的 otherParentId 已足够表达
 *
 * @returns {Array<{op:'update', relId, attrs} | {op:'add', memberId, relatedId, relationType, attrs}>}
 */
export function planOtherParentAssignment({ anchorId, child, otherParentId, relationships, memberMap }) {
  const ops = [{ op: 'update', relId: child.relationId, attrs: { otherParentId } }]
  if (otherParentId == null) return ops

  const other = memberMap.get(otherParentId)
  if (!other || other.isSpouseMember) return ops

  const mirror = findParentChildRelation(otherParentId, child.id, relationships)
  const childType = child.isAdopted ? RelationType.ADOPTED_CHILD : RelationType.CHILD
  if (!mirror) {
    ops.push({
      op: 'add',
      memberId: otherParentId,
      relatedId: child.id,
      relationType: childType,
      attrs: { otherParentId: anchorId },
    })
  } else if (!('otherParentId' in attrsOf(mirror))) {
    ops.push({ op: 'update', relId: mirror.id, attrs: { otherParentId: anchorId } })
  }
  return ops
}
