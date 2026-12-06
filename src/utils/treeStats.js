import {
  ACTIVE_SPOUSE_TYPES,
  Gender,
  RelationType,
  SPOUSE_TYPES,
} from '../config/relationTypes'
import { parentChildOf } from '../domain/unionAttrs'

const pairKey = (a, b) => [a, b].map(String).sort().join('-')

/**
 * 族谱统计。
 * 婚姻对数 = 存续 + 离异的婚姻（同一对人只算一次）；非婚伴侣不算婚姻，单独统计。
 * 一人多段婚姻按「对」分别计入。
 */
export function computeTreeStats(members, relationships) {
  if (!members?.length) return {}

  const total = members.length
  const male = members.filter(m => m.gender === Gender.MALE).length
  const female = members.filter(m => m.gender === Gender.FEMALE).length

  // 代数 BFS
  const parentChildMap = new Map()
  const childIds = new Set()
  for (const r of relationships) {
    const pc = parentChildOf(r)
    if (!pc) continue
    if (!parentChildMap.has(pc.parentId)) parentChildMap.set(pc.parentId, new Set())
    parentChildMap.get(pc.parentId).add(pc.childId)
    childIds.add(pc.childId)
  }
  const roots = members.filter(m => !childIds.has(m.id))
  let generations = 0
  if (roots.length) {
    const queue = roots.map(r => ({ id: r.id, depth: 1 }))
    const visited = new Set()
    let maxDepth = 1
    while (queue.length) {
      const { id, depth } = queue.shift()
      if (visited.has(id)) continue
      visited.add(id)
      if (depth > maxDepth) maxDepth = depth
      ;(parentChildMap.get(id) || new Set()).forEach(cid => queue.push({ id: cid, depth: depth + 1 }))
    }
    generations = maxDepth
  }

  // 结合统计：婚姻（存续 / 离异）与非婚伴侣各自按「对」去重
  const marriages = new Map()
  const partners = new Set()
  for (const r of relationships) {
    const key = pairKey(r.memberId, r.relatedId)
    if (r.relationType === RelationType.PARTNER) partners.add(key)
    else if (SPOUSE_TYPES.has(r.relationType)) {
      const prev = marriages.get(key)
      // 同一对人存续状态优先
      if (!prev || ACTIVE_SPOUSE_TYPES.has(r.relationType)) marriages.set(key, r.relationType)
    }
  }
  const activeMarriages = [...marriages.values()].filter(t => ACTIVE_SPOUSE_TYPES.has(t)).length
  const couples = marriages.size

  // 平均子女
  const familyChildCount = [...parentChildMap.values()].map(s => s.size).filter(n => n > 0)
  const avgChildren = familyChildCount.length
    ? (familyChildCount.reduce((a, b) => a + b, 0) / familyChildCount.length).toFixed(1)
    : '0'

  // 姓氏
  const surnameSet = new Set(members.map(m => m.name?.charAt(0)).filter(Boolean))

  const detail = [`存续 ${activeMarriages}`, `离异 ${couples - activeMarriages}`]
  if (partners.size) detail.push(`非婚伴侣 ${partners.size}`)

  return {
    total, male, female, generations,
    couples,
    activeMarriages,
    divorcedMarriages: couples - activeMarriages,
    partners: partners.size,
    marriageDetail: detail.join(' · '),
    avgChildren,
    surnames: surnameSet.size,
    surnameList: [...surnameSet].join('、'),
  }
}
