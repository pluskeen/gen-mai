/**
 * 继亲 / 非婚生 称谓判定（纯函数，只读 indexes）。
 *
 * 依赖 indexes 中的两张表：
 *   unionByPair       Map<pairKey, rel>        结合边（婚姻 / 伴侣）
 *   parentLinksByChild Map<childId, link[]>    亲子边附加信息 { parentId, childId, adopted, hasOther, otherParentId }
 *
 * 约定：otherParentId 缺省（hasOther=false）= 尚未确认，一律保持旧行为，不做继亲判定。
 */
import { RelationType } from '../../config/relationTypes.js'

export function pairKey(a, b) {
  const x = String(a)
  const y = String(b)
  return x < y ? `${x}\u0000${y}` : `${y}\u0000${x}`
}

export const tag = (text, sensitive = false) => ({ text, sensitive })

function unionBetween(indexes, a, b) {
  if (a == null || b == null) return null
  return indexes.unionByPair.get(pairKey(a, b)) ?? null
}

/** 子女的某条亲子边（可指定父/母），用于读 otherParentId */
export function parentLinkOf(indexes, childId, parentId) {
  return (indexes.parentLinksByChild.get(childId) ?? []).find(l => l.parentId === parentId) ?? null
}

/** 子女的某位父/母 parentId 的另一方：{ has, id }（id 为 null 表示明确不详；has=false 为未确认） */
export function otherParentOf(indexes, childId, parentId) {
  const links = indexes.parentLinksByChild.get(childId) ?? []
  const direct = links.find(l => l.parentId === parentId && l.hasOther)
  if (direct) return { has: true, id: direct.otherParentId }
  const reverse = links.find(l => l.hasOther && l.otherParentId === parentId)
  if (reverse) return { has: true, id: reverse.parentId }
  return { has: false, id: null }
}

/**
 * 基准人 baseId 的亲生/养父母 parentId 的另一位配偶 sp（不是基准人的另一方父母）称谓。
 * 返回 { title, tags } 或 null（无法判定，保持旧称呼）。
 *
 *   父之妻 → 继母；母之夫 → 继父；非婚伴侣 → 父亲/母亲的伴侣。已离婚的由前姻亲修正加「前」。
 */
export function classifyStepParent(indexes, baseId, parentMember, spMember) {
  const other = otherParentOf(indexes, baseId, parentMember.id)
  if (!other.has) return null
  const rel = unionBetween(indexes, parentMember.id, spMember.id)
  if (!rel) return null

  if (rel.relationType === RelationType.PARTNER) {
    return { title: `${parentMember.gender === 'male' ? '父亲' : '母亲'}的伴侣`, tags: [] }
  }
  if (parentMember.gender === 'male' && spMember.gender === 'female') return { title: '继母', tags: [] }
  if (parentMember.gender === 'female' && spMember.gender === 'male') return { title: '继父', tags: [] }
  return null
}

/**
 * 基准人祖辈（父亲的父母 / 母亲的父母）grandMember 的另一位配偶 spMember 称谓。
 * viaChildId 是基准人通向该祖辈的那位父/母（祖辈的亲生子女）；
 * 判定规则同 classifyStepParent，称呼换成祖辈：继祖母 / 继祖父，母系一侧为继外祖母 / 继外祖父。
 * 返回 { title, tags } 或 null（亲子边未写明另一方等无法判定时，保持旧称呼）。
 */
export function classifyStepGrandparent(indexes, viaChildId, grandMember, spMember, paternal) {
  const base = classifyStepParent(indexes, viaChildId, grandMember, spMember)
  if (!base) return null
  const side = paternal ? '祖' : '外祖'
  const title = base.title.endsWith('的伴侣')
    ? `${side}${grandMember.gender === 'male' ? '父' : '母'}的伴侣`
    : base.title.replace(/^继(母|父)$/, (_, role) => `继${side}${role}`)
  return { title, tags: base.tags }
}

/** 配偶的子女（不是基准人所生）称谓：继子 / 继女 */
export function stepChildTitle(childGender) {
  return childGender === 'male' ? '继子' : '继女'
}

/** 同父异母 / 同母异父（仅当双方父母都已确认且恰有一方不同） */
export function halfSiblingTag(indexes, baseId, targetId) {
  const a = indexes.parentsByChildId.get(baseId)
  const b = indexes.parentsByChildId.get(targetId)
  if (!a || !b) return null
  const sameFather = a.father && b.father && a.father === b.father
  const sameMother = a.mother && b.mother && a.mother === b.mother
  if (sameFather && a.mother && b.mother && a.mother !== b.mother) return tag('同父异母')
  if (sameMother && a.father && b.father && a.father !== b.father) return tag('同母异父')
  return null
}

/** 出身标签：非婚伴侣所生 → 非婚生（敏感，分享/导出默认隐藏） */
export function originTags(indexes, childId) {
  for (const link of indexes.parentLinksByChild.get(childId) ?? []) {
    if (link.adopted || !link.hasOther || link.otherParentId == null) continue
    const rel = unionBetween(indexes, link.parentId, link.otherParentId)
    if (rel?.relationType === RelationType.PARTNER) return [tag('非婚生', true)]
  }
  return []
}
