/**
 * 婚姻 / 伴侣边与亲子边的附加属性（relationships.attrs）读写，以及旧数据归一化。
 *
 * 婚姻边（spouse / divorced / partner）attrs：
 *   kind           名分（MarriageKind），partner 边不填
 *   orderBy        { [memberId]: n }，各方视角下的第几段结合，从 1 开始
 * 亲子边（son / daughter / adopted_* / father / mother）attrs：
 *   otherParentId  另一方亲生父/母 id；null = 明确不详；缺省 = 尚未确认
 */
import {
  ACTIVE_SPOUSE_TYPES,
  CHILD_FIRST_TYPES,
  CHILD_TYPES,
  MARRIAGE_KIND_LABEL,
  MarriageKind,
  PARENT_FIRST_TYPES,
  RelationType,
  SPOUSE_TYPES,
  UNION_TYPES,
} from '../config/relationTypes'

export function attrsOf(rel) {
  const a = rel?.attrs
  return a && typeof a === 'object' && !Array.isArray(a) ? a : {}
}

export function partnerIdOf(rel, memberId) {
  return rel.memberId === memberId ? rel.relatedId : rel.memberId
}

/** 名分文案：按配偶一方（即被称呼者）的性别取词；非婚伴侣固定为「伴侣」 */
export function marriageKindLabel(rel, partnerGender) {
  if (rel.relationType === RelationType.PARTNER) return '伴侣'
  const kind = attrsOf(rel).kind
  const label = MARRIAGE_KIND_LABEL[kind]
  if (!label) return ''
  return partnerGender === 'male' ? label.male : label.female
}

/** 名分下拉选项（value 为 MarriageKind），文案按配偶性别区分 */
export function marriageKindOptions(partnerGender) {
  const side = partnerGender === 'male' ? 'male' : 'female'
  return Object.values(MarriageKind).map(kind => ({ value: kind, label: MARRIAGE_KIND_LABEL[kind][side] }))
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
  if (PARENT_FIRST_TYPES.has(rel.relationType)) return { parentId: rel.memberId, childId: rel.relatedId }
  if (CHILD_FIRST_TYPES.has(rel.relationType)) return { parentId: rel.relatedId, childId: rel.memberId }
  return null
}

export function findParentChildRelation(parentId, childId, relationships) {
  return relationships.find(r => {
    const pc = parentChildOf(r)
    return pc && pc.parentId === parentId && pc.childId === childId
  }) ?? null
}

/** 婚姻边上「本族一方」：外来配偶的对方；双方同为本族或同为外来时取 memberId */
function clanSideId(rel, memberMap) {
  const a = memberMap.get(rel.memberId)
  const b = memberMap.get(rel.relatedId)
  if (a?.isSpouseMember && !b?.isSpouseMember) return rel.relatedId
  return rel.memberId
}

function defaultKind(rel, memberMap) {
  const order = attrsOf(rel).orderBy?.[String(clanSideId(rel, memberMap))]
  return !Number.isFinite(order) || order <= 1 ? MarriageKind.PRINCIPAL : MarriageKind.SUCCESSOR
}

/**
 * 新建关系时补全 attrs 默认值：结合边补双方婚序，婚姻边补名分。
 * relationships 为写入前的现有关系。
 */
export function withUnionDefaults(rel, relationships, memberMap) {
  const attrs = { ...attrsOf(rel) }
  if (UNION_TYPES.has(rel.relationType)) {
    const orderBy = { ...(attrs.orderBy ?? {}) }
    for (const id of [rel.memberId, rel.relatedId]) {
      if (!Number.isFinite(orderBy[String(id)])) orderBy[String(id)] = nextUnionOrder(id, relationships)
    }
    attrs.orderBy = orderBy
  }
  const next = { ...rel, attrs }
  if (SPOUSE_TYPES.has(rel.relationType) && !attrs.kind) {
    attrs.kind = defaultKind(next, memberMap)
  }
  return next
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
 * 旧数据推断另一方亲生父母，优先级：
 *   1. 父辈的配偶/伴侣在 biologicalChildIds 中认领了该子女
 *   2. 该子女另有一条来自父辈配偶/伴侣、或异性成员的亲子边
 *   3. 旧默认规则：未被任何人认领时，归属父辈唯一的（存续）外来配偶，且该配偶认领名单为空
 * 推断不出时保持缺省（待确认）。
 */
function inferOtherParentId(parentId, childId, ctx) {
  const { memberMap, claimsByChild, partnersOf, parentEdgesByChild } = ctx
  const partners = partnersOf.get(parentId) ?? []
  const partnerIds = new Set(partners.map(p => p.id))

  const claimants = (claimsByChild.get(childId) ?? []).filter(id => id !== parentId)
  const partnerClaimants = claimants.filter(id => partnerIds.has(id))
  if (partnerClaimants.length === 1) return partnerClaimants[0]
  if (claimants.length > 0) return undefined

  const parentGender = memberMap.get(parentId)?.gender
  const coParents = [...new Set(
    (parentEdgesByChild.get(childId) ?? [])
      .filter(pid => pid !== parentId)
      .filter(pid => partnerIds.has(pid) || (parentGender && memberMap.get(pid)?.gender && memberMap.get(pid).gender !== parentGender)),
  )]
  if (coParents.length === 1) return coParents[0]
  if (coParents.length > 1) return undefined

  const defaults = partners.filter(p =>
    p.isMarriage &&
    memberMap.get(p.id)?.isSpouseMember &&
    !(memberMap.get(p.id)?.biologicalChildIds?.length),
  )
  const active = defaults.filter(p => p.isActive)
  if (active.length === 1) return active[0].id
  if (active.length === 0 && defaults.length === 1) return defaults[0].id
  return undefined
}

function fillOtherParents(rels, members, memberMap) {
  const claimsByChild = new Map()
  for (const m of members) {
    if (!m.isSpouseMember) continue
    for (const cid of m.biologicalChildIds ?? []) {
      if (!claimsByChild.has(cid)) claimsByChild.set(cid, [])
      claimsByChild.get(cid).push(m.id)
    }
  }

  const partnersOf = new Map()
  const parentEdgesByChild = new Map()
  for (const r of rels) {
    if (UNION_TYPES.has(r.relationType)) {
      const entry = (id) => ({
        id,
        isMarriage: SPOUSE_TYPES.has(r.relationType),
        isActive: ACTIVE_SPOUSE_TYPES.has(r.relationType),
      })
      if (!partnersOf.has(r.memberId)) partnersOf.set(r.memberId, [])
      if (!partnersOf.has(r.relatedId)) partnersOf.set(r.relatedId, [])
      partnersOf.get(r.memberId).push(entry(r.relatedId))
      partnersOf.get(r.relatedId).push(entry(r.memberId))
      continue
    }
    const pc = parentChildOf(r)
    if (!pc) continue
    if (!parentEdgesByChild.has(pc.childId)) parentEdgesByChild.set(pc.childId, [])
    parentEdgesByChild.get(pc.childId).push(pc.parentId)
  }

  const ctx = { memberMap, claimsByChild, partnersOf, parentEdgesByChild }
  for (const r of rels) {
    if (!CHILD_TYPES.has(r.relationType)) continue
    if ('otherParentId' in r.attrs) continue
    const { parentId, childId } = parentChildOf(r)
    const other = inferOtherParentId(parentId, childId, ctx)
    if (other !== undefined) r.attrs.otherParentId = other
  }
}

/**
 * 旧数据归一化（幂等）：
 *   - 补齐 attrs 对象
 *   - remarried 合并为 spouse
 *   - 结合边补双方婚序（按现有数组顺序）、婚姻边补名分
 *   - 亲子边按 biologicalChildIds 等旧规则推断 otherParentId
 * 未变化的关系保持原对象引用。
 * @returns {{ relationships: object[], changed: boolean }}
 */
export function normalizeUnionData(members, relationships) {
  const memberMap = new Map(members.map(m => [m.id, m]))
  const rels = relationships.map(cloneRel)

  for (const r of rels) {
    if (r.relationType === RelationType.REMARRIED) r.relationType = RelationType.SPOUSE
  }
  fillUnionOrders(rels)
  for (const r of rels) {
    if (SPOUSE_TYPES.has(r.relationType) && !r.attrs.kind) r.attrs.kind = defaultKind(r, memberMap)
  }
  fillOtherParents(rels, members, memberMap)

  let changed = false
  const result = rels.map((r, i) => {
    const orig = relationships[i]
    if (JSON.stringify(r) === JSON.stringify(orig)) return orig
    changed = true
    return r
  })
  return { relationships: result, changed }
}
