/**
 * changeSummary.js
 * 由变更条目的 before / after 重建中文摘要。
 *
 * 摘要**不入库**：数据库只存结构化差异，展示时在前端拼。
 * 否则改个客户端就能让「新增张三」的包实际删掉 30 人（文档 §4.1）。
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

/** 按 kind 取色彩语义，与全局色板一致（§9.2） */
export function itemTone(kind) {
  if (kind === 'member_add' || kind === 'relation_add') return 'add'
  if (kind === 'member_delete' || kind === 'relation_delete') return 'danger'
  return 'update'
}

/** 该条目是否属于「删除」类（危险操作） */
export function isDeleteItem(item) {
  return item?.kind === 'member_delete' || item?.kind === 'relation_delete'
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
      if (m?.id === undefined || m?.id === null) continue
      map.set(m.id, m)
    }
  }
  return map
}

function nameOf(memberMap, id) {
  if (id === undefined || id === null) return '（未知成员）'
  return memberMap.get(id)?.name || `#${id}`
}

/** 取出条目里代表「这条关系」的对象（新增/修改用 after，删除用 before） */
function relationPayloadOf(item) {
  const source = item.kind === 'relation_delete' ? item.before : item.after
  if (!source || typeof source !== 'object') return null
  return {
    memberId:     source.memberId,
    relatedId:    source.relatedId,
    relationType: source.relationType,
    attrs:        source.attrs ?? {},
  }
}

function fieldLabelList(labels, fields) {
  return fields.map(f => labels[f] ?? f).join('、')
}

/**
 * 单条摘要（一句中文，不含术语）。
 * @param {object} item
 * @param {Map<number, {name?: string}>} memberMap
 * @returns {string}
 */
export function describeItem(item, memberMap = new Map()) {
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
      const rel = relationPayloadOf(item)
      if (!rel) return '新增关系'
      return `新增关系：${relationSentence(memberMap, rel)}`
    }

    case 'relation_update': {
      const rel = relationPayloadOf(item)
      const fields = Object.keys(after)
      const head = rel ? `修改关系：${relationSentence(memberMap, rel)}` : '修改关系'
      if (fields.includes('relationType') && before.relationType && after.relationType) {
        return `${head}（${relationTypeLabel(before.relationType)} → ${relationTypeLabel(after.relationType)}）`
      }
      return fields.length ? `${head}（${fieldLabelList(RELATION_FIELD_LABELS, fields)}）` : head
    }

    case 'relation_delete': {
      const rel = relationPayloadOf(item)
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
 * 整包摘要：数量 + 逐条文案。
 * @param {object[]} items
 * @param {{ memberMap?: Map, members?: object[] }} [options]
 */
export function summarizeItems(items = [], options = {}) {
  const memberMap = options.memberMap ?? buildMemberMap(options.members)
  const counts = summarizeCounts(items)
  return {
    counts,
    text: countsText(counts),
    lines: items.map(item => ({
      id:     item.id,
      kind:   item.kind,
      tone:   itemTone(item.kind),
      text:   describeItem(item, memberMap),
      status: item.status ?? 'pending',
    })),
  }
}
