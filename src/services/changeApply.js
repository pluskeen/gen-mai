/**
 * changeApply.js
 * 把变更条目应用到「本机正式副本」，并保证依赖闭包与可回滚。
 *
 * 纯函数：不读写 localStorage，不碰 store。调用方负责快照与推送。
 *
 * 两件事必须在这里做完：
 *   1. 依赖闭包（文档 §7.1）
 *      接受「删除成员」必须连带该成员的全部关系删除，否则推上去 GT001 关系悬空，
 *      整棵正式树都推不上去；接受「新增关系」必须两端成员都存在。
 *   2. before 一致性（文档 §7.2 冲突判定）
 *      条目的 before 必须与当前正式副本一致，否则说明正式版已被改过 → 标 conflict。
 *      这条判定必须在「应用前」做，应用之后再比就永远自洽。
 */
import { stableKey } from './changeDiff'

const APPLY_ORDER = [
  'member_add',
  'member_update',
  'relation_add',
  'relation_update',
  'relation_delete',
  'member_delete',
  'alias_update',
]

function cloneGraph(graph) {
  return {
    members:       JSON.parse(JSON.stringify(graph?.members ?? [])),
    relationships: JSON.parse(JSON.stringify(graph?.relationships ?? [])),
    titleAliases:  { ...(graph?.titleAliases ?? {}) },
  }
}

function indexById(list) {
  const map = new Map()
  for (const row of list ?? []) {
    if (row?.id === undefined || row?.id === null) continue
    map.set(row.id, row)
  }
  return map
}

/** 关系两端是否都指向该成员 */
function touchesMember(relation, memberId) {
  return relation?.memberId === memberId || relation?.relatedId === memberId
}

/**
 * 计算「接受这批条目」实际要应用的全部条目（含依赖闭包）。
 *
 * @param {object} params
 * @param {object[]} params.items       该变更包的全部条目
 * @param {Array<string|number>} params.selectedIds 用户勾选要接受的条目 id
 * @param {{ members: any[], relationships: any[] }} params.graph 当前本机正式副本
 * @returns {{
 *   planIds: Array<string|number>,
 *   implied: Array<{ kind: string, targetRelationId?: any, reason: string }>,
 *   blocked: Array<{ itemId: any, reason: string }>
 * }}
 *   implied：包里没写、但必须连带执行的关系删除（记不到条目上的部分）
 *   blocked：无法接受，必须先把依赖处理掉
 */
export function planClosure({ items = [], selectedIds = [], graph }) {
  const itemById = new Map(items.map(it => [it.id, it]))
  const relById = indexById(graph?.relationships)
  const memberById = indexById(graph?.members)

  const planIds = new Set()
  for (const id of selectedIds) {
    const item = itemById.get(id)
    if (item) planIds.add(id)
  }

  const implied = []
  const blocked = []
  const impliedRelIds = new Set()

  // 反复扫描到稳定：新增的关系可能又要补端点成员
  let changed = true
  while (changed) {
    changed = false
    const plannedItems = [...planIds].map(id => itemById.get(id)).filter(Boolean)
    const plannedMemberAdds = new Set(
      plannedItems.filter(it => it.kind === 'member_add').map(it => it.targetMemberId),
    )
    const plannedMemberDeletes = plannedItems
      .filter(it => it.kind === 'member_delete')
      .map(it => it.targetMemberId)

    // 1. 删除成员 → 连带其全部关系删除
    for (const memberId of plannedMemberDeletes) {
      for (const relation of relById.values()) {
        if (!touchesMember(relation, memberId)) continue
        if (impliedRelIds.has(relation.id)) continue

        const relItem = items.find(it =>
          it.kind === 'relation_delete' && it.targetRelationId === relation.id,
        )
        if (!relItem) {
          // 包里没这条关系改动：应用时静默连带删除（推送后云端同样没有它）
          impliedRelIds.add(relation.id)
          implied.push({
            kind:             'relation_delete',
            targetRelationId: relation.id,
            reason:           '删除成员时连带删除其关系',
          })
          changed = true
          continue
        }
        if (relItem.status === 'rejected') {
          blocked.push({
            itemId: memberId,
            reason: '该成员的关系已被拒绝，请先处理依赖条目',
          })
          continue
        }
        if (!planIds.has(relItem.id)) {
          planIds.add(relItem.id)
          changed = true
        }
      }
    }

    // 2. 新增 / 修改关系 → 两端成员必须存在（本机已有，或同批新增）
    for (const item of plannedItems) {
      if (item.kind !== 'relation_add' && item.kind !== 'relation_update') continue
      const payload = item.kind === 'relation_delete' ? item.before : item.after
      const endpoints = [payload?.memberId, payload?.relatedId]
      for (const endpoint of endpoints) {
        if (endpoint === undefined || endpoint === null) continue
        if (memberById.has(endpoint) || plannedMemberAdds.has(endpoint)) continue

        const addItem = items.find(it =>
          it.kind === 'member_add' && it.targetMemberId === endpoint,
        )
        if (!addItem) {
          blocked.push({
            itemId: item.id,
            reason: '关系指向的成员不在正式树中',
          })
          continue
        }
        if (addItem.status === 'rejected') {
          blocked.push({
            itemId: item.id,
            reason: '关系指向的成员已被拒绝，请先处理依赖条目',
          })
          continue
        }
        if (!planIds.has(addItem.id)) {
          planIds.add(addItem.id)
          changed = true
        }
      }
    }
  }

  return { planIds: [...planIds], implied, blocked }
}

/** 逐字段校验 before 是否与当前值一致；返回不一致的字段名 */
function mismatchFields(current, before, fields) {
  const out = []
  for (const field of fields) {
    if (!(field in before)) continue
    if (stableKey(current?.[field] ?? null) !== stableKey(before[field] ?? null)) out.push(field)
  }
  return out
}

/** 只用于判断「内容是否相同」的字段：id 是 key，时间戳不参与比较 */
const IGNORED_COMPARE_FIELDS = new Set(['id', 'createdAt', 'updatedAt'])

/**
 * 已存在的行是否就是本条要新增的那份内容。
 *
 * 仅凭 id 存在不能判定「已应用」：id 可能被另一条并发新增占用（内容不同，
 * 那是真冲突）。必须逐字段比对 after，才能区分重放与撞车。
 */
function sameContent(existing, target) {
  if (!existing) return false
  const fields = Object.keys(target ?? {})
  if (!fields.length) return false
  return fields.every(field =>
    IGNORED_COMPARE_FIELDS.has(field)
      || stableKey(existing[field] ?? null) === stableKey(target[field] ?? null),
  )
}

/**
 * 应用一条条目到工作副本；返回 'applied' | 'skipped' | 'conflict'。
 * 一切判定都在写入前完成，避免写一半再回退。
 */
function applyOne(item, working, indexes) {
  const { memberById, relById, members, relationships } = working

  switch (item.kind) {
    case 'member_add': {
      const existing = memberById.get(item.targetMemberId)
      // 已应用过（内容一致）→ skipped；id 被占但内容不同 → 真冲突
      if (existing) return sameContent(existing, item.after) ? 'skipped' : 'conflict'
      const member = { ...(item.after ?? {}) }
      member.id = item.targetMemberId
      members.push(member)
      memberById.set(member.id, member)
      return 'applied'
    }

    case 'member_update': {
      const current = memberById.get(item.targetMemberId)
      if (!current) return 'conflict'
      const before = item.before ?? {}
      const after = item.after ?? {}
      const mismatch = mismatchFields(current, before, Object.keys(before))
      if (mismatch.length) {
        // 当前值已等于 after：说明已被应用过，不算冲突
        const alreadyApplied = mismatch.every(k => stableKey(current[k] ?? null) === stableKey(after[k] ?? null))
        if (alreadyApplied) return 'skipped'
        return 'conflict'
      }
      const next = { ...current, ...after }
      members[indexes.memberIndex.get(current.id)] = next
      memberById.set(current.id, next)
      return 'applied'
    }

    case 'member_delete': {
      if (!memberById.has(item.targetMemberId)) return 'skipped'
      const id = item.targetMemberId
      const before = item.before ?? {}
      // 只校验姓名：成员字段可能已被其他条目改过，名字是唯一稳定的识别依据
      if (before.name !== undefined) {
        const current = memberById.get(id)
        if ((current?.name ?? '') !== before.name) return 'conflict'
      }
      working.members = members.filter(m => m.id !== id)
      working.relationships = relationships.filter(r => !touchesMember(r, id))
      rebuildIndexes(working)
      return 'applied'
    }

    case 'relation_add': {
      const existing = relById.get(item.targetRelationId)
      // 同 member_add：内容一致即已应用，id 撞车才算冲突
      if (existing) return sameContent(existing, item.after) ? 'skipped' : 'conflict'
      const relation = { ...(item.after ?? {}) }
      relation.id = item.targetRelationId
      if (!memberById.has(relation.memberId) || !memberById.has(relation.relatedId)) {
        return 'conflict'
      }
      working.relationships.push(relation)
      rebuildIndexes(working)
      return 'applied'
    }

    case 'relation_update': {
      const current = relById.get(item.targetRelationId)
      if (!current) return 'conflict'
      const before = item.before ?? {}
      const after = item.after ?? {}
      const mismatch = mismatchFields(current, before, Object.keys(before))
      if (mismatch.length) {
        const alreadyApplied = mismatch.every(k => stableKey(current[k] ?? null) === stableKey(after[k] ?? null))
        return alreadyApplied ? 'skipped' : 'conflict'
      }
      const next = { ...current, ...after }
      const idx = working.relationships.findIndex(r => r.id === current.id)
      working.relationships[idx] = next
      rebuildIndexes(working)
      return 'applied'
    }

    case 'relation_delete': {
      if (!relById.has(item.targetRelationId)) return 'skipped'
      working.relationships = working.relationships.filter(r => r.id !== item.targetRelationId)
      rebuildIndexes(working)
      return 'applied'
    }

    case 'alias_update': {
      const code = item.after?.code ?? item.before?.code
      if (!code) return 'skipped'
      const next = item.after?.value ?? null
      // 与其他类型一致：先按 before 校验当前正式版，被改过就判冲突，
      // 不能无条件覆盖 —— 否则 owner 刚改的称谓会被静默冲掉。
      if (item.before && 'value' in item.before) {
        const current = working.titleAliases?.[code] ?? null
        if (stableKey(current) !== stableKey(item.before.value ?? null)) {
          // 当前值已等于目标值 → 已生效，跳过
          if (stableKey(current) === stableKey(next)) return 'skipped'
          return 'conflict'
        }
      }
      if (next) working.titleAliases[code] = next
      else delete working.titleAliases[code]
      return 'applied'
    }

    default:
      return 'conflict'
  }
}

function rebuildIndexes(working) {
  working.memberById = indexById(working.members)
  working.relById = indexById(working.relationships)
  working.indexes = {
    memberIndex: new Map(working.members.map((m, i) => [m.id, i])),
  }
}

/**
 * 把条目应用到图上（不做校验，只做结构与 before 判定）。
 *
 * @param {{ members: any[], relationships: any[], titleAliases?: object }} graph 应用前的正式副本
 * @param {object[]} items 要应用的条目（含闭包）
 * @param {{ implied?: object[] }} [options] planClosure 的 implied 关系删除
 * @returns {{ graph: object, applied: any[], conflicts: any[], skipped: any[] }}
 */
export function applyItems(graph, items, { implied = [] } = {}) {
  const working = cloneGraph(graph)
  rebuildIndexes(working)

  const applied = []
  const conflicts = []
  const skipped = []

  const sorted = [...items].sort(
    (a, b) => APPLY_ORDER.indexOf(a.kind) - APPLY_ORDER.indexOf(b.kind),
  )

  for (const item of sorted) {
    const result = applyOne(item, working, working.indexes)
    if (result === 'applied') applied.push(item)
    else if (result === 'skipped') skipped.push(item)
    else conflicts.push(item)
  }

  // 闭包连带的关系删除：包里没有对应条目，直接按 id 删
  for (const imp of implied) {
    working.relationships = working.relationships.filter(r => r.id !== imp.targetRelationId)
  }

  return {
    graph: {
      members:       working.members,
      relationships: working.relationships,
      titleAliases:  working.titleAliases,
    },
    applied,
    conflicts,
    skipped,
  }
}

function pushMark(list, id) {
  if (id === undefined || id === null) return
  if (!list.includes(id)) list.push(id)
}

/**
 * 预览图：与 applyItems 同源，唯一差别是「删除保留占位」。
 *
 * 预览要让人看见「会删掉什么」，所以 member_delete / relation_delete / implied
 * 都不真的从图里移除，只记标记；取消预览时由调用方用快照整图还原。
 *
 * @param {{ members: any[], relationships: any[], titleAliases?: object }} graph 预览前的本机图
 * @param {object[]} items 要预览的条目（已通过 planClosure / detectConflicts）
 * @param {{ implied?: object[] }} [options]
 * @returns {{
 *   graph: object,
 *   marks: {
 *     memberAdded: any[], memberChanged: any[], memberRemoved: any[],
 *     relationAdded: any[], relationChanged: any[], relationRemoved: any[]
 *   }
 * }}
 */
export function buildPreviewGraph(graph, items = [], { implied = [] } = {}) {
  const working = cloneGraph(graph)
  rebuildIndexes(working)

  const marks = {
    memberAdded:     [],
    memberChanged:   [],
    memberRemoved:   [],
    relationAdded:   [],
    relationChanged: [],
    relationRemoved: [],
  }

  const sorted = [...items].sort(
    (a, b) => APPLY_ORDER.indexOf(a.kind) - APPLY_ORDER.indexOf(b.kind),
  )

  for (const item of sorted) {
    switch (item.kind) {
      case 'member_add': {
        const id = item.targetMemberId
        // 已存在（服务端记 skipped 的情况）：按修改展示，不再重复插入
        if (working.memberById.has(id)) {
          pushMark(marks.memberChanged, id)
          break
        }
        const member = { ...(item.after ?? {}), id }
        working.members.push(member)
        working.memberById.set(id, member)
        pushMark(marks.memberAdded, id)
        break
      }

      case 'member_update': {
        const id = item.targetMemberId
        const current = working.memberById.get(id)
        if (!current) break
        const next = { ...current, ...(item.after ?? {}) }
        const idx = working.members.findIndex(m => m.id === id)
        if (idx !== -1) working.members[idx] = next
        working.memberById.set(id, next)
        pushMark(marks.memberChanged, id)
        break
      }

      case 'member_delete': {
        // 幽灵节点：保留占位，只记标记
        if (working.memberById.has(item.targetMemberId)) {
          pushMark(marks.memberRemoved, item.targetMemberId)
        }
        break
      }

      case 'relation_add': {
        const id = item.targetRelationId
        if (working.relById.has(id)) {
          pushMark(marks.relationChanged, id)
          break
        }
        const relation = { ...(item.after ?? {}), id }
        working.relationships.push(relation)
        working.relById.set(id, relation)
        pushMark(marks.relationAdded, id)
        break
      }

      case 'relation_update': {
        const id = item.targetRelationId
        const current = working.relById.get(id)
        if (!current) break
        const next = { ...current, ...(item.after ?? {}) }
        const idx = working.relationships.findIndex(r => r.id === id)
        if (idx !== -1) working.relationships[idx] = next
        working.relById.set(id, next)
        pushMark(marks.relationChanged, id)
        break
      }

      case 'relation_delete': {
        // 幽灵边：保留占位，只记标记
        if (working.relById.has(item.targetRelationId)) {
          pushMark(marks.relationRemoved, item.targetRelationId)
        }
        break
      }

      case 'alias_update': {
        const code = item.after?.code ?? item.before?.code
        if (!code) break
        const value = item.after?.value ?? null
        if (value) working.titleAliases[code] = value
        else delete working.titleAliases[code]
        break
      }

      default:
        break
    }
  }

  // 闭包连带的关系删除：画布上也要留幽灵虚线
  for (const imp of implied) {
    if (working.relById.has(imp.targetRelationId)) {
      pushMark(marks.relationRemoved, imp.targetRelationId)
    }
  }

  return {
    graph: {
      members:       working.members,
      relationships: working.relationships,
      titleAliases:  working.titleAliases,
    },
    marks,
  }
}

/**
 * 接受前的冲突预判定（不改任何数据）。
 * 面板需要在「勾选时」就给出哪些条目需要处理，而不是等到点接受才失败。
 *
 * @returns {Array<{ itemId: any, reason: string }>}
 */
export function detectConflicts(items, graph) {
  const memberById = indexById(graph?.members)
  const relById = indexById(graph?.relationships)
  // 与 planClosure 同口径：同批 member_add 会按 APPLY_ORDER 先于 relation_add 写入
  const plannedMemberAdds = new Set(
    (items ?? [])
      .filter(it => it.kind === 'member_add' && !memberById.has(it.targetMemberId))
      .map(it => it.targetMemberId),
  )
  const memberExists = id => memberById.has(id) || plannedMemberAdds.has(id)
  const problems = []

  // 判定口径必须与 applyItems 完全一致，否则会出现
  // 「放行到应用是安全的，却在前置检查被整包拒绝」——刷新后再接受就卡在这里。
  for (const item of items ?? []) {
    if (item.kind === 'member_update') {
      const current = memberById.get(item.targetMemberId)
      if (!current) {
        problems.push({ itemId: item.id, reason: '正式版已没有该成员' })
        continue
      }
      const mismatch = mismatchFields(current, item.before ?? {}, Object.keys(item.before ?? {}))
      if (mismatch.length) {
        const after = item.after ?? {}
        const already = mismatch.every(k => stableKey(current[k] ?? null) === stableKey(after[k] ?? null))
        if (!already) problems.push({ itemId: item.id, reason: '正式版已改动' })
      }
    } else if (item.kind === 'member_delete') {
      const current = memberById.get(item.targetMemberId)
      // 成员已不存在 = 这条删除已生效（applyItems 同样记 skipped），不是冲突
      if (!current) continue
      if (item.before?.name !== undefined && (current.name ?? '') !== item.before.name) {
        problems.push({ itemId: item.id, reason: '正式版已改动' })
      }
    } else if (item.kind === 'relation_update' || item.kind === 'relation_delete') {
      const current = relById.get(item.targetRelationId)
      // 关系已不存在 = 已删除（relation_delete 已生效 / 成员删除连带），不算冲突
      if (!current) {
        if (item.kind === 'relation_update') {
          problems.push({ itemId: item.id, reason: '正式版已没有该关系' })
        }
        continue
      }
      if (item.kind === 'relation_update') {
        const mismatch = mismatchFields(current, item.before ?? {}, Object.keys(item.before ?? {}))
        if (mismatch.length) {
          const after = item.after ?? {}
          const already = mismatch.every(k => stableKey(current[k] ?? null) === stableKey(after[k] ?? null))
          if (!already) problems.push({ itemId: item.id, reason: '正式版已改动' })
        }
      }
    } else if (item.kind === 'relation_add') {
      const after = item.after ?? {}
      const existing = relById.get(item.targetRelationId)
      if (existing) {
        // 内容一致 = 已应用（skipped）；id 被占但内容不同 = 真冲突
        if (!sameContent(existing, after)) {
          problems.push({ itemId: item.id, reason: '正式版已有该关系' })
        }
      } else if (!memberExists(after.memberId) || !memberExists(after.relatedId)) {
        problems.push({ itemId: item.id, reason: '关系指向的成员不在正式树中' })
      }
    } else if (item.kind === 'member_add') {
      const existing = memberById.get(item.targetMemberId)
      if (existing && !sameContent(existing, item.after)) {
        problems.push({ itemId: item.id, reason: '正式版已有该成员' })
      }
    } else if (item.kind === 'alias_update') {
      // 称谓别名此前没有任何冲突检测：applyItems 会无条件覆盖，
      // owner 刚改过的称谓会被静默冲掉。这里补上与成员字段同样的判定。
      const code = item.after?.code ?? item.before?.code
      if (!code) continue
      const currentValue = graph?.titleAliases?.[code] ?? null
      const beforeValue = item.before?.value ?? null
      if (stableKey(currentValue) !== stableKey(beforeValue)) {
        const afterValue = item.after?.value ?? null
        // 当前值已等于目标值 → 这一条其实已经生效，不算冲突
        if (stableKey(currentValue) !== stableKey(afterValue)) {
          problems.push({ itemId: item.id, reason: '正式版已改动' })
        }
      }
    }
  }

  return problems
}
