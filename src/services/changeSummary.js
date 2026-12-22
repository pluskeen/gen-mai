/**
 * changeSummary.js
 * 由变更条目的 before / after 重建中文摘要。
 *
 * 摘要**不入库**：数据库只存结构化差异，展示时在前端拼。
 * 否则改个客户端就能让「新增张三」的包实际删掉 30 人（文档 §3.1）。
 */
import { relationSentence, relationTypeLabel } from '../utils/relationLabels'

/** 成员字段 -> 中文名 */
const MEMBER_FIELD_LABELS = {
  id:             '编号',
  name:           '姓名',
  gender:         '性别',
  birthDate:      '出生日期',
  deathDate:      '去世日期',
  birthDateLunar: '农历出生日期',
  deathDateLunar: '农历去世日期',
  isDeceased:     '是否去世',
  avatar:         '头像',
  phones:         '手机号',
  notes:          '备注',
  isSpouseMember: '配偶标记',
  attrs:          '附加信息',
}

/** 关系字段 -> 中文名 */
const RELATION_FIELD_LABELS = {
  id:           '编号',
  memberId:     '成员',
  relatedId:    '关联成员',
  relationType: '关系类型',
  attrs:        '附加信息',
}

/** 按 kind 取色彩语义，与全局色板一致（§8.5） */
export function itemTone(kind) {
  if (kind === 'member_add' || kind === 'relation_add') return 'add'
  if (kind === 'member_delete' || kind === 'relation_delete') return 'danger'
  return 'update'
}

/** 该条目是否属于「删除」类（危险操作） */
export function isDeleteItem(item) {
  return item?.kind === 'member_delete' || item?.kind === 'relation_delete'
}

/** 成员 id 统一成可比较的 key（避免 number / string 对不上 → 摘要显示 #id） */
export function memberKey(id) {
  if (id === undefined || id === null || id === '') return null
  const n = Number(id)
  return Number.isFinite(n) ? n : id
}

/**
 * 合并多份成员列表为 id -> 成员 的查找表。
 * 变更包里的 after.name / before.name 也一并登记，
 * 保证成员已被删除时摘要仍显示名字而不是 #id。
 */
export function buildMemberMap(...lists) {
  const map = new Map()
  for (const list of lists) {
    for (const m of list ?? []) {
      const key = memberKey(m?.id)
      if (key === null) continue
      const prev = map.get(key)
      // 后写入的若缺 name，保留已有名字
      const name = m.name || prev?.name
      map.set(key, name ? { ...prev, ...m, id: key, name } : { ...prev, ...m, id: key })
    }
  }
  return map
}

function nameOf(memberMap, id) {
  const key = memberKey(id)
  if (key === null) return '（未知成员）'
  return memberMap.get(key)?.name || `#${id}`
}

/**
 * 关系 id -> 关系对象。relation_update 的 before/after 是字段差集，
 * 两端成员通常不在条目里，摘要必须回查本机关系才能拼出姓名。
 */
export function buildRelationMap(...lists) {
  const map = new Map()
  for (const list of lists) {
    for (const rel of list ?? []) {
      const key = memberKey(rel?.id)
      if (key === null) continue
      map.set(key, rel)
    }
  }
  return map
}

function lookupRelation(relationMap, id) {
  const key = memberKey(id)
  if (key === null || !relationMap) return null
  return relationMap.get(key) ?? relationMap.get(id) ?? null
}

/**
 * 取出条目里代表「这条关系」的对象。
 * 新增用 after，删除用 before；修改是字段差集，缺的端点从 before / 本机关系补。
 */
function relationPayloadOf(item, relationMap = new Map()) {
  const before = item.before && typeof item.before === 'object' ? item.before : {}
  const after = item.after && typeof item.after === 'object' ? item.after : {}
  const source = item.kind === 'relation_delete' ? before : after
  const stored = lookupRelation(relationMap, item.targetRelationId)
  const memberId = source.memberId ?? before.memberId ?? after.memberId ?? stored?.memberId
  const relatedId = source.relatedId ?? before.relatedId ?? after.relatedId ?? stored?.relatedId
  const relationType = source.relationType ?? after.relationType ?? before.relationType ?? stored?.relationType
  if (memberId == null || relatedId == null) return null
  return {
    memberId,
    relatedId,
    relationType,
    attrs: source.attrs ?? after.attrs ?? before.attrs ?? stored?.attrs ?? {},
  }
}

function fieldLabelList(labels, fields) {
  return fields.map(f => labels[f] ?? f).join('、')
}

/**
 * 单条摘要（一句中文，不含术语）。
 * @param {object} item
 * @param {Map<number, {name?: string}>} memberMap
 * @param {Map<number, object>} [relationMap]
 * @returns {string}
 */
export function describeItem(item, memberMap = new Map(), relationMap = new Map()) {
  if (!item) return ''
  const after = item.after ?? {}
  const before = item.before ?? {}

  switch (item.kind) {
    case 'member_add':
      return `新增成员【${after.name || '未命名'}】`

    case 'member_update': {
      const fields = Object.keys(after)
      return `修改成员【${nameOf(memberMap, item.targetMemberId)}】${fields.length ? `：${fieldLabelList(MEMBER_FIELD_LABELS, fields)}` : ''}`
    }

    case 'member_delete':
      return `删除成员【${before.name || nameOf(memberMap, item.targetMemberId)}】`

    case 'relation_add': {
      const rel = relationPayloadOf(item, relationMap)
      if (!rel) return '新增关系'
      return `新增关系：${relationSentence(memberMap, rel)}`
    }

    case 'relation_update': {
      const rel = relationPayloadOf(item, relationMap)
      const fields = Object.keys(after)
      const head = rel ? `修改关系：${relationSentence(memberMap, rel)}` : '修改关系'
      if (fields.includes('relationType') && before.relationType && after.relationType) {
        return `${head}（${relationTypeLabel(before.relationType)} → ${relationTypeLabel(after.relationType)}）`
      }
      return fields.length ? `${head}（${fieldLabelList(RELATION_FIELD_LABELS, fields)}）` : head
    }

    case 'relation_delete': {
      const rel = relationPayloadOf(item, relationMap)
      return rel ? `删除关系：${relationSentence(memberMap, rel)}` : '删除关系'
    }

    case 'alias_update': {
      const code = after.code ?? before.code ?? ''
      const next = after.value
      if (!next) return `移除称谓别名（${code}）`
      return `设置称谓别名：${code} → ${next}`
    }

    default:
      return '未知变更'
  }
}

/**
 * 汇总数量。
 * @param {object[]} items
 * @returns {{ add: number, update: number, delete: number, relation: number, total: number }}
 */
export function summarizeCounts(items = []) {
  const counts = { add: 0, update: 0, delete: 0, relation: 0, total: items.length }
  for (const item of items) {
    if (item.kind === 'member_add') counts.add += 1
    else if (item.kind === 'member_update') counts.update += 1
    else if (item.kind === 'member_delete') counts.delete += 1
    else counts.relation += 1
  }
  return counts
}

/**
 * 一行数量摘要：`新增 3 人 · 修改 5 人 · 删除 1 人 · 关系 4 条`
 * 只列非零项，全零时给空字符串。
 */
export function countsText(counts) {
  const parts = []
  if (counts.add) parts.push(`新增 ${counts.add} 人`)
  if (counts.update) parts.push(`修改 ${counts.update} 人`)
  if (counts.delete) parts.push(`删除 ${counts.delete} 人`)
  if (counts.relation) parts.push(`关系 ${counts.relation} 条`)
  return parts.join(' · ')
}

/**
 * 是否允许展开字段明细。
 * 仅新增/修改成员需要看字段；关系与删除的一句摘要已够用。
 */
export function canExpandItem(item) {
  const kind = item?.kind
  return kind === 'member_add' || kind === 'member_update'
}

const DETAIL_FIELD_LABELS = {
  ...MEMBER_FIELD_LABELS,
  ...RELATION_FIELD_LABELS,
  code:  '称谓',
  value: '别名',
}

/** 明细展示顺序：公历/农历生日、去世日期各自挨着 */
const DETAIL_FIELD_ORDER = [
  'name',
  'gender',
  'birthDate',
  'birthDateLunar',
  'deathDate',
  'deathDateLunar',
  'isDeceased',
  'avatar',
  'phones',
  'notes',
  'isSpouseMember',
  'attrs',
  'relationType',
  'memberId',
  'relatedId',
  'code',
  'value',
]

function sortDetailFields(fields) {
  const rank = new Map(DETAIL_FIELD_ORDER.map((f, i) => [f, i]))
  return [...fields].sort((a, b) => {
    const ra = rank.has(a) ? rank.get(a) : 1000
    const rb = rank.has(b) ? rank.get(b) : 1000
    if (ra !== rb) return ra - rb
    return String(a).localeCompare(String(b))
  })
}

function valuesEqual(a, b) {
  return stableDetailKey(a) === stableDetailKey(b)
}

function stableDetailKey(value) {
  if (value === null || value === undefined) return 'null'
  if (Array.isArray(value)) return `[${value.map(stableDetailKey).join(',')}]`
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableDetailKey(value[k])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function isBlankDetailValue(value) {
  if (value === null || value === undefined || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'object') return Object.keys(value).length === 0
  return false
}

/** 面向审合面板的字段值展示（避免把 base64 / 原始 id 甩给用户） */
export function renderDetailValue(field, value, memberMap = new Map()) {
  if (field === 'avatar') return isBlankDetailValue(value) ? '（空）' : '已设置'
  if (field === 'gender') {
    if (value === 'male') return '男'
    if (value === 'female') return '女'
    return isBlankDetailValue(value) ? '（空）' : String(value)
  }
  if (field === 'memberId' || field === 'relatedId') {
    return nameOf(memberMap, value)
  }
  if (value === null || value === undefined || value === '') return '（空）'
  if (Array.isArray(value)) return value.length ? value.join('、') : '（空）'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/**
 * 字段级明细行：只列真正有变化的字段。
 * 新增成员：跳过仍为空的字段；修改成员：before/after 本身已是差集，再滤掉相等项。
 * @returns {{ field: string, label: string, before: string, after: string }[]}
 */
export function itemDetailRows(item, memberMap = new Map()) {
  if (!canExpandItem(item)) return []
  const before = item.before ?? {}
  const after = item.after ?? {}
  const fields = sortDetailFields(
    [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(f => f !== 'id'),
  )
  const rows = []
  for (const field of fields) {
    const b = before[field]
    const a = after[field]
    if (valuesEqual(b, a)) continue
    // 新增：两边都空的字段不必展示
    if (item.kind === 'member_add' && isBlankDetailValue(a) && isBlankDetailValue(b)) continue
    rows.push({
      field,
      label: DETAIL_FIELD_LABELS[field] ?? field,
      before: renderDetailValue(field, b, memberMap),
      after:  renderDetailValue(field, a, memberMap),
    })
  }
  return rows
}

/**
 * 整包摘要：数量 + 逐条文案。
 * @param {object[]} items
 * @param {{ memberMap?: Map, members?: object[] }} [options]
 */
export function summarizeItems(items = [], options = {}) {
  const memberMap = options.memberMap ?? buildMemberMap(options.members)
  const relationMap = options.relationMap ?? buildRelationMap(options.relationships)
  const counts = summarizeCounts(items)
  return {
    counts,
    text: countsText(counts),
    lines: items.map(item => ({
      id:     item.id,
      kind:   item.kind,
      tone:   itemTone(item.kind),
      text:   describeItem(item, memberMap, relationMap),
    })),
  }
}
