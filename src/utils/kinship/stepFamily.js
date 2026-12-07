/**
 * 继亲 / 庶出 / 非婚生 称谓判定（纯函数，只读 indexes）。
 *
 * 依赖 indexes 中的两张表：
 *   unionByPair       Map<pairKey, rel>        结合边（婚姻 / 伴侣）
 *   parentLinksByChild Map<childId, link[]>    亲子边附加信息 { parentId, childId, adopted, hasOther, otherParentId }
 *
 * 约定：otherParentId 缺省（hasOther=false）= 尚未确认，一律保持旧行为，不做继亲判定。
 */
import { Legitimacy, MarriageKind, RelationType } from '../../config/relationTypes.js'
import { attrsOf, marriageKindLabel, unionOrderOf } from '../../domain/unionAttrs.js'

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

function isPrincipalLike(rel) {
  const kind = attrsOf(rel).kind
  return kind === MarriageKind.PRINCIPAL || kind === MarriageKind.EQUAL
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
 *   父之妾 → 庶母；父之正妻/平妻 → 嫡母（若比生母更晚且生母也是正室/平妻，则为继母）；
 *   父之继室 / 事实婚姻 → 继母；母之夫 → 继父；非婚伴侣 → 父亲/母亲的伴侣。
 */
export function classifyStepParent(indexes, baseId, parentMember, spMember) {
  const other = otherParentOf(indexes, baseId, parentMember.id)
  if (!other.has) return null
  const rel = unionBetween(indexes, parentMember.id, spMember.id)
  if (!rel) return null

  const parentWord = parentMember.gender === 'male' ? '父亲' : '母亲'
  if (rel.relationType === RelationType.PARTNER) {
    return { title: `${parentWord}的伴侣`, tags: [] }
  }

  const kindTag = marriageKindLabel(rel, spMember.gender)
  const tags = kindTag ? [tag(kindTag)] : []

  if (parentMember.gender === 'male' && spMember.gender === 'female') {
    const kind = attrsOf(rel).kind
    if (kind === MarriageKind.CONCUBINE) return { title: '庶母', tags }
    if (isPrincipalLike(rel)) {
      const motherUnion = unionBetween(indexes, parentMember.id, other.id)
      const later = motherUnion
        && unionOrderOf(rel, parentMember.id) > unionOrderOf(motherUnion, parentMember.id)
      // 平妻与正室并立，始终是嫡母；只有「又一位正室」晚于同为正室的生母才算继母
      if (kind !== MarriageKind.EQUAL && later && isPrincipalLike(motherUnion)) return { title: '继母', tags }
      return { title: '嫡母', tags }
    }
    return { title: '继母', tags }
  }
  if (parentMember.gender === 'female' && spMember.gender === 'male') {
    return { title: '继父', tags }
  }
  return null
}

/**
 * 基准人祖辈（父亲的父母 / 母亲的父母）grandMember 的另一位配偶 spMember 称谓。
 * viaChildId 是基准人通向该祖辈的那位父/母（祖辈的亲生子女）；
 * 判定规则同 classifyStepParent，称呼换成祖辈：庶祖母 / 继祖母 / 嫡祖母 / 继祖父，
 * 母系一侧为庶外祖母 / 继外祖母 / 嫡外祖母 / 继外祖父。
 * 返回 { title, tags } 或 null（亲子边未写明另一方等无法判定时，保持旧称呼）。
 */
export function classifyStepGrandparent(indexes, viaChildId, grandMember, spMember, paternal) {
  const base = classifyStepParent(indexes, viaChildId, grandMember, spMember)
  if (!base) return null
  const side = paternal ? '祖' : '外祖'
  const title = base.title.endsWith('的伴侣')
    ? `${side}${grandMember.gender === 'male' ? '父' : '母'}的伴侣`
    : base.title.replace(/^(庶|嫡|继)(母|父)$/, (_, prefix, role) => `${prefix}${side}${role}`)
  return { title, tags: base.tags }
}

/**
 * 名分标签文案。名分描述的是「外来一方」在这段结合里的身份：
 * 基准人是族内成员时取配偶的性别（如外来丈夫「后夫」）；
 * 基准人自己是外来配偶、对方是族内成员时，名分说的是基准人本人，取基准人的性别。
 */
export function unionKindTagText(rel, baseMember, spMember) {
  const ownerIsBase = !!baseMember?.isSpouseMember && !spMember?.isSpouseMember
  return marriageKindLabel(rel, (ownerIsBase ? baseMember : spMember)?.gender)
}

/** 配偶的子女（不是基准人所生）称谓：妾所生为庶子/庶女，其余为继子/继女 */
export function stepChildTitle(indexes, viaParentId, otherParentId, childGender) {
  const union = otherParentId != null ? unionBetween(indexes, viaParentId, otherParentId) : null
  const isConcubineChild = union && attrsOf(union).kind === MarriageKind.CONCUBINE
  const male = childGender === 'male'
  if (isConcubineChild) return male ? '庶子' : '庶女'
  return male ? '继子' : '继女'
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

/** 出身标签：妾所生 → 庶出；非婚伴侣所生 → 非婚生（敏感，分享/导出默认隐藏） */
export function originTags(indexes, childId) {
  const tags = []
  for (const link of indexes.parentLinksByChild.get(childId) ?? []) {
    if (link.adopted) continue
    // 手动标注优先于自动判定（含「另一方不详」的情形）
    if (link.legitimacy === Legitimacy.SECONDARY) { tags.push(tag('庶出', true)); continue }
    if (link.legitimacy === Legitimacy.ILLEGITIMATE) { tags.push(tag('非婚生', true)); continue }
    if (link.legitimacy === Legitimacy.LEGITIMATE) continue
    if (!link.hasOther || link.otherParentId == null) continue
    const rel = unionBetween(indexes, link.parentId, link.otherParentId)
    if (!rel) continue
    if (rel.relationType === RelationType.PARTNER) tags.push(tag('非婚生', true))
    else if (attrsOf(rel).kind === MarriageKind.CONCUBINE) tags.push(tag('庶出', true))
  }
  const seen = new Set()
  return tags.filter(t => (seen.has(t.text) ? false : seen.add(t.text)))
}
