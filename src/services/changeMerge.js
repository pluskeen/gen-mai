/**
 * changeMerge.js
 * 协作者「先合并再提交」的纯计算部分。
 *
 * 三方关系（Git 心智）：
 *   base   —— 上次与正式版对齐时的快照（zu_pu_submitted_base_*）
 *   cloud  —— 当前正式云端
 *   local  —— 本机工作副本
 *
 * 云端改动 = diff(base, cloud)，我的改动 = diff(base, local)。
 * 我的改动里凡是与云端改动撞同一处（同一成员同一字段 / 同一关系 / 同一别名），
 * 必须由用户逐条决定「采用云端」还是「保留我的」；不撞的自动叠加。
 *
 * 合并完成的唯一标志：本机基线重新等于最新正式版。
 */
import { diffGraphs, stableKey } from './changeDiff'

/** 一条条目「作用点」的稳定标识：同 kind + 同目标 + 同字段集 */
export function itemAnchor(item) {
  const fieldKey = Object.keys({
    ...(item.before ?? {}),
    ...(item.after ?? {}),
  }).sort().join(',')

  if (item.kind === 'alias_update') {
    const code = item.after?.code ?? item.before?.code
    return `alias_update|${code}`
  }
  if (String(item.kind).startsWith('relation_')) {
    if (item.kind === 'relation_add') {
      const after = item.after ?? {}
      return `relation_add|${after.memberId}|${after.relatedId}|${after.relationType}`
    }
    return `${item.kind}|${item.targetRelationId}|${fieldKey}`
  }
  if (item.kind === 'member_add') {
    return `member_add|${item.targetMemberId}`
  }
  return `${item.kind}|${item.targetMemberId}|${fieldKey}`
}

function memberTouched(item) {
  if (item.kind === 'alias_update') return null
  if (String(item.kind).startsWith('relation_')) {
    const payload = item.kind === 'relation_delete' ? item.before : item.after
    return [payload?.memberId, payload?.relatedId].filter(v => v !== undefined && v !== null)
  }
  return item.targetMemberId === undefined || item.targetMemberId === null
    ? []
    : [item.targetMemberId]
}

/**
 * 判断「我的条目」是否与「云端条目」相撞。
 * 相撞判定刻意宽松：同一条关系、同一成员的任何字段改动都算相撞。
 * 宁可多问一次，也不要在用户不知情时用云端值覆盖他的编辑。
 */
export function collides(mine, theirs) {
  const a = itemAnchor(mine)
  const b = itemAnchor(theirs)
  if (a === b) return true

  // 别名按 code 判
  if (mine.kind === 'alias_update' && theirs.kind === 'alias_update') return a === b

  const mineMembers = new Set(memberTouched(mine))
  if (mineMembers.size === 0) return false
  return memberTouched(theirs).some(id => mineMembers.has(id))
}

/**
 * 生成合并计划。
 *
 * @param {object} params
 * @param {object} params.base  上次对齐快照
 * @param {object} params.cloud 当前正式云端
 * @param {object} params.local 本机工作副本
 * @returns {{
 *   cloudItems: object[],  云端改了什么（步骤 1）
 *   myItems: object[],     我的未交改动（步骤 2）
 *   conflicts: object[],   需要逐条决定的我的条目（步骤 3）
 *   autoKeep: object[],    不撞、可直接保留的我的条目
 *   cloudOnly: object[],   只有云端改了、我没动的条目（仅供展示）
 * }}
 */
export function buildMergePlan({ base, cloud, local }) {
  const cloudItems = diffGraphs(base, cloud)
  const myItems = diffGraphs(base, local)

  const conflicts = []
  const autoKeep = []
  for (const mine of myItems) {
    const hit = cloudItems.some(theirs => collides(mine, theirs))
    if (hit) conflicts.push(mine)
    else autoKeep.push(mine)
  }

  const myAnchors = new Set(myItems.map(itemAnchor))
  const cloudOnly = cloudItems.filter(item => !myAnchors.has(itemAnchor(item)))

  return { cloudItems, myItems, conflicts, autoKeep, cloudOnly }
}

/**
 * 按用户决定产出「合并后的图」。
 *
 * @param {object} cloud 当前正式云端
 * @param {object[]} keepItems 要「保留我的」条目（自动保留 + 用户选择保留）
 * @returns {{ members: any[], relationships: any[], titleAliases: object }}
 */
export function buildMergedGraph(cloud, keepItems) {
  const graph = {
    members:       JSON.parse(JSON.stringify(cloud?.members ?? [])),
    relationships: JSON.parse(JSON.stringify(cloud?.relationships ?? [])),
    titleAliases:  { ...(cloud?.titleAliases ?? {}) },
  }

  const memberById = new Map(graph.members.map(m => [m.id, m]))
  const memberIndex = new Map(graph.members.map((m, i) => [m.id, i]))
  const relById = new Map(graph.relationships.map(r => [r.id, r]))

  const order = [
    'member_add',
    'member_update',
    'relation_add',
    'relation_update',
    'relation_delete',
    'member_delete',
    'alias_update',
  ]
  const sorted = [...keepItems].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))

  for (const item of sorted) {
    switch (item.kind) {
      case 'member_add': {
        if (memberById.has(item.targetMemberId)) break
        const member = { ...(item.after ?? {}), id: item.targetMemberId }
        graph.members.push(member)
        memberById.set(member.id, member)
        memberIndex.set(member.id, graph.members.length - 1)
        break
      }
      case 'member_update': {
        const current = memberById.get(item.targetMemberId)
        if (!current) break
        const next = { ...current, ...(item.after ?? {}) }
        graph.members[memberIndex.get(current.id)] = next
        memberById.set(next.id, next)
        break
      }
      case 'member_delete': {
        const id = item.targetMemberId
        graph.members = graph.members.filter(m => m.id !== id)
        graph.relationships = graph.relationships.filter(r => r.memberId !== id && r.relatedId !== id)
        memberById.delete(id)
        for (const [rid, rel] of [...relById]) {
          if (rel.memberId === id || rel.relatedId === id) relById.delete(rid)
        }
        break
      }
      case 'relation_add': {
        if (relById.has(item.targetRelationId)) break
        const relation = { ...(item.after ?? {}), id: item.targetRelationId }
        if (!memberById.has(relation.memberId) || !memberById.has(relation.relatedId)) break
        graph.relationships.push(relation)
        relById.set(relation.id, relation)
        break
      }
      case 'relation_update': {
        const current = relById.get(item.targetRelationId)
        if (!current) break
        const next = { ...current, ...(item.after ?? {}) }
        const idx = graph.relationships.findIndex(r => r.id === current.id)
        graph.relationships[idx] = next
        relById.set(next.id, next)
        break
      }
      case 'relation_delete': {
        graph.relationships = graph.relationships.filter(r => r.id !== item.targetRelationId)
        relById.delete(item.targetRelationId)
        break
      }
      case 'alias_update': {
        const code = item.after?.code ?? item.before?.code
        if (!code) break
        const value = item.after?.value
        if (value) graph.titleAliases[code] = value
        else delete graph.titleAliases[code]
        break
      }
      default:
        break
    }
  }

  return graph
}

/** 云端与本机是否已无差异（用于「合并后可以提交」的判定） */
export function graphsEqual(a, b) {
  return stableKey(a?.members ?? []) === stableKey(b?.members ?? []) &&
    stableKey(a?.relationships ?? []) === stableKey(b?.relationships ?? []) &&
    stableKey(a?.titleAliases ?? {}) === stableKey(b?.titleAliases ?? {})
}
