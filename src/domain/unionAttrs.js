/**
 * 婚姻 / 伴侣边与亲子边的附加属性（relationships.attrs）读写，以及旧数据归一化。
 *
 * 结合边（spouse / divorced / partner）attrs：
 *   orderBy           { [memberId]: n }，各方视角下的第几段结合，从 1 开始
 *   divorceDate       离婚日期（公历，同成员生卒日期格式），仅 divorced 边，选填
 *   divorceDateLunar  离婚日期的农历原文兜底，仅 divorced 边，选填
 * 亲子边（child / adopted_child，memberId 是父/母）attrs：
 *   otherParentId  另一方父/母 id；null = 明确不详；缺省 = 尚未确认
 * 同辈边（sibling）attrs：
 *   elderId        年长一方 id，缺省 = 长幼不详
 */
import { CHILD_TYPES, UNION_TYPES } from '../config/relationTypes'

/** 已废弃的 attrs 字段（婚姻名分、子女出身标注），加载时清除 */
const OBSOLETE_ATTR_KEYS = ['kind', 'legitimacy']
/** 离婚日期字段，恢复为存续婚姻时一并清除 */
export const DIVORCE_DATE_KEYS = ['divorceDate', 'divorceDateLunar']

export function attrsOf(rel) {
  const a = rel?.attrs
  return a && typeof a === 'object' && !Array.isArray(a) ? a : {}
}

export function partnerIdOf(rel, memberId) {
  return rel.memberId === memberId ? rel.relatedId : rel.memberId
}

export function unionOrderOf(rel, memberId) {
  const n = attrsOf(rel).orderBy?.[String(memberId)]
  return Number.isFinite(n) ? n : Infinity
}

/** 某成员的结合边，按其视角婚序排序（无婚序者按数组顺序排在后面） */
export function listUnionRelations(memberId, relationships, types = UNION_TYPES) {
  const list = []
  relationships.forEach((r, index) => {
    if (!types.has(r.relationType)) return
    if (r.memberId !== memberId && r.relatedId !== memberId) return
    list.push({ r, index })
  })
  list.sort((a, b) => (unionOrderOf(a.r, memberId) - unionOrderOf(b.r, memberId)) || (a.index - b.index))
  return list.map(x => x.r)
}

export function nextUnionOrder(memberId, relationships) {
  let max = 0
  let count = 0
  for (const r of relationships) {
    if (!UNION_TYPES.has(r.relationType)) continue
    if (r.memberId !== memberId && r.relatedId !== memberId) continue
    count += 1
    const n = attrsOf(r).orderBy?.[String(memberId)]
    if (Number.isFinite(n)) max = Math.max(max, n)
  }
  return Math.max(max, count) + 1
}

/** 亲子边的（父辈 id, 子辈 id）；非亲子边返回 null */
export function parentChildOf(rel) {
  return CHILD_TYPES.has(rel.relationType) ? { parentId: rel.memberId, childId: rel.relatedId } : null
}

export function findParentChildRelation(parentId, childId, relationships) {
  return relationships.find(r => {
    const pc = parentChildOf(r)
    return pc && pc.parentId === parentId && pc.childId === childId
  }) ?? null
}

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']

/** 婚次文案：1 → 一婚，2 → 二婚，10 → 十婚，12 → 十二婚 */
export function marriageOrdinalText(n) {
  if (!Number.isFinite(n) || n < 1) return ''
  if (n < 10) return `${CN_DIGITS[n]}婚`
  if (n < 100) {
    const tens = Math.floor(n / 10)
    const ones = n % 10
    return `${tens === 1 ? '' : CN_DIGITS[tens]}十${ones ? CN_DIGITS[ones] : ''}婚`
  }
  return `${n}婚`
}

/**
 * 新建关系时补全 attrs 默认值：结合边补双方婚序。
 * relationships 为写入前的现有关系。
 */
export function withUnionDefaults(rel, relationships) {
  const attrs = { ...attrsOf(rel) }
  if (UNION_TYPES.has(rel.relationType)) {
    const orderBy = { ...(attrs.orderBy ?? {}) }
    for (const id of [rel.memberId, rel.relatedId]) {
      if (!Number.isFinite(orderBy[String(id)])) orderBy[String(id)] = nextUnionOrder(id, relationships)
    }
    attrs.orderBy = orderBy
  }
  return { ...rel, attrs }
}

function cloneRel(r) {
  const attrs = { ...attrsOf(r) }
  if (attrs.orderBy) attrs.orderBy = { ...attrs.orderBy }
  return { ...r, attrs }
}

function fillUnionOrders(rels) {
  const idxByMember = new Map()
  rels.forEach((r, i) => {
    if (!UNION_TYPES.has(r.relationType)) return
    for (const id of [r.memberId, r.relatedId]) {
      if (!idxByMember.has(id)) idxByMember.set(id, [])
      idxByMember.get(id).push(i)
    }
  })
  for (const [id, idxs] of idxByMember) {
    const key = String(id)
    let max = 0
    for (const i of idxs) {
      const n = rels[i].attrs.orderBy?.[key]
      if (Number.isFinite(n)) max = Math.max(max, n)
    }
    for (const i of idxs) {
      const a = rels[i].attrs
      if (Number.isFinite(a.orderBy?.[key])) continue
      max += 1
      a.orderBy = { ...(a.orderBy ?? {}), [key]: max }
    }
  }
}

/**
 * 补全默认值（幂等）：补齐 attrs 对象；结合边补双方婚序（按现有数组顺序）；清除已废弃的 attrs 字段。
 * 用于示例数据等只写了配偶边、未经 addRelationship 补默认值的批量数据。
 * 未变化的关系保持原对象引用。
 * @returns {{ relationships: object[], changed: boolean }}
 */
export function normalizeUnionData(relationships) {
  const rels = relationships.map(cloneRel)

  fillUnionOrders(rels)
  for (const r of rels) {
    for (const key of OBSOLETE_ATTR_KEYS) delete r.attrs[key]
  }

  let changed = false
  const result = rels.map((r, i) => {
    const orig = relationships[i]
    if (JSON.stringify(r) === JSON.stringify(orig)) return orig
    changed = true
    return r
  })
  return { relationships: result, changed }
}
