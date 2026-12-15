/**
 * changeDiff.js
 * 把「本机工作副本」与「已提交基线」的差异拆成可审合条目。
 *
 * 粒度（定死，避免审合列表爆炸）：
 *   一个成员一条 member_update（多字段变化合并进同一条）
 *   一条关系一条 relation_update
 *   一个 relationCode 一条 alias_update
 *
 * 这些字段不参与比较：
 *   createdAt / updatedAt（每台设备、每次保存都会变）
 *   id（作为 key 使用）
 *
 * 生成 diff 时 `before` 必须取自基线快照，不能取当前工作副本，
 * 否则「应用前冲突判定」永远自洽、永远检测不出冲突。
 */

/** 参与差异比较的成员字段（与 syncService.memberToRow 对齐，去掉时间戳与 id） */
export const MEMBER_FIELDS = [
  'name', 'gender', 'birthDate', 'deathDate', 'birthDateLunar', 'deathDateLunar',
  'isDeceased', 'avatar', 'phones', 'notes', 'isSpouseMember', 'attrs',
]

/** 参与差异比较的关系字段 */
export const RELATION_FIELDS = ['memberId', 'relatedId', 'relationType', 'attrs']

/** 递归按 key 排序后序列化，用于稳定的值比较 */
export function stableKey(value) {
  if (value === null || value === undefined) return 'null'
  if (Array.isArray(value)) return `[${value.map(stableKey).join(',')}]`
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableKey(value[k])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function normalizePhones(value) {
  if (!Array.isArray(value)) return []
  return value.filter(p => typeof p === 'string' && p.trim())
}

/** 取出成员的比较用值（只保留内容字段，统一缺省值） */
export function pickMemberFields(member) {
  const out = {}
  for (const field of MEMBER_FIELDS) {
    if (field === 'phones') out[field] = normalizePhones(member?.phones)
    else if (field === 'isDeceased' || field === 'isSpouseMember') out[field] = Boolean(member?.[field])
    else if (field === 'attrs') out[field] = member?.attrs && typeof member.attrs === 'object' ? member.attrs : {}
    else out[field] = member?.[field] ?? ''
  }
  return out
}

/** 取出关系的比较用值 */
export function pickRelationFields(relation) {
  return {
    memberId:     relation?.memberId ?? null,
    relatedId:    relation?.relatedId ?? null,
    relationType: relation?.relationType ?? '',
    attrs:        relation?.attrs && typeof relation.attrs === 'object' ? relation.attrs : {},
  }
}

/**
 * 逐字段求出 before / after 中真正变化的字段。
 * @returns {{ before: object, after: object } | null} 无变化返回 null
 */
function diffFields(prev, next, fields) {
  const before = {}
  const after = {}
  let changed = false
  for (const field of fields) {
    if (stableKey(prev[field]) === stableKey(next[field])) continue
    before[field] = prev[field]
    after[field] = next[field]
    changed = true
  }
  return changed ? { before, after } : null
}

function indexById(list) {
  const map = new Map()
  for (const row of list ?? []) {
    if (row?.id === undefined || row?.id === null) continue
    map.set(row.id, row)
  }
  return map
}

/**
 * 计算提交条目。
 *
 * @param {{ members: any[], relationships: any[], titleAliases?: Record<string,string> }} base
 * @param {{ members: any[], relationships: any[], titleAliases?: Record<string,string> }} working
 * @returns {Array<{ kind, targetMemberId?, targetRelationId?, before, after }>}
 */
export function diffGraphs(base, working) {
  const items = []

  const baseMembers = indexById(base?.members)
  const workMembers = indexById(working?.members)

  // 1. 新增成员：先于关系，保证 owner 接受时端点存在
  for (const [id, member] of workMembers) {
    if (baseMembers.has(id)) continue
    items.push({
      kind:           'member_add',
      targetMemberId: id,
      before:         {},
      after:          { ...pickMemberFields(member), id },
    })
  }

  // 2. 修改成员
  for (const [id, member] of workMembers) {
    const prev = baseMembers.get(id)
    if (!prev) continue
    const delta = diffFields(pickMemberFields(prev), pickMemberFields(member), MEMBER_FIELDS)
    if (!delta) continue
    items.push({
      kind:           'member_update',
      targetMemberId: id,
      before:         delta.before,
      after:          delta.after,
    })
  }

  // 3. 新增关系
  const baseRels = indexById(base?.relationships)
  const workRels = indexById(working?.relationships)
  for (const [id, relation] of workRels) {
    if (baseRels.has(id)) continue
    items.push({
      kind:             'relation_add',
      targetRelationId: id,
      before:           {},
      after:            { ...pickRelationFields(relation), id },
    })
  }

  // 4. 修改关系
  for (const [id, relation] of workRels) {
    const prev = baseRels.get(id)
    if (!prev) continue
    const delta = diffFields(pickRelationFields(prev), pickRelationFields(relation), RELATION_FIELDS)
    if (!delta) continue
    items.push({
      kind:             'relation_update',
      targetRelationId: id,
      before:           delta.before,
      after:            delta.after,
    })
  }

  // 5. 删除关系：先于删除成员，应用时不会出现悬空边
  for (const [id, relation] of baseRels) {
    if (workRels.has(id)) continue
    items.push({
      kind:             'relation_delete',
      targetRelationId: id,
      before:           pickRelationFields(relation),
      after:            {},
    })
  }

  // 6. 删除成员
  for (const [id, member] of baseMembers) {
    if (workMembers.has(id)) continue
    items.push({
      kind:           'member_delete',
      targetMemberId: id,
      before:         { name: member?.name ?? '', id },
      after:          {},
    })
  }

  // 7. 称谓别名
  const baseAliases = base?.titleAliases && typeof base.titleAliases === 'object' ? base.titleAliases : {}
  const workAliases = working?.titleAliases && typeof working.titleAliases === 'object' ? working.titleAliases : {}
  const codes = new Set([...Object.keys(baseAliases), ...Object.keys(workAliases)])
  for (const code of codes) {
    const prev = baseAliases[code] ?? null
    const next = workAliases[code] ?? null
    if (prev === next) continue
    items.push({
      kind:   'alias_update',
      before: { code, value: prev },
      after:  { code, value: next },
    })
  }

  return items
}
