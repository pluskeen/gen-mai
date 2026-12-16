/**
 * 族谱 JSON 数据导入 / 导出。
 *
 * 导出：{ exportedAt, trees: [{ id, name, dateCalendar, marriagePolicy, titleAliases, members, relationships }] }
 * 导入冲突策略：skip | overwrite | duplicate（由调用方决策）。
 * members 可含 birthDateLunar / deathDateLunar（农历原文兜底，本地/导出保留）。
 * relationships 可含 attrs（婚序、离婚日期、另一方父母、长幼）。
 * 关系类型不在当前支持列表中的文件（旧版本导出）整体拒绝导入。
 */
import { normalizeMarriagePolicy, RELATION_TYPES } from '../config/relationTypes'

function normalizeTitleAliases(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [code, label] of Object.entries(raw)) {
    if (typeof label === 'string' && label) out[code] = label
  }
  return out
}

/**
 * 将指定族谱导出为 JSON 文件并触发下载。
 * @param {string[]} treeIds
 * @param {{ trees: { id, name, dateCalendar? }[] }} treeListStore
 */
export function exportTrees(treeIds, treeListStore) {
  const selectedMeta = treeListStore.trees.filter(t => treeIds.includes(t.id))

  const trees = selectedMeta.map(meta => {
    try {
      const raw  = localStorage.getItem(`zu_pu_tree_${meta.id}`)
      const data = raw ? JSON.parse(raw) : {}
      return {
        id:            meta.id,
        name:          meta.name,
        dateCalendar:  meta.dateCalendar  ?? 'solar',
        marriagePolicy: normalizeMarriagePolicy(meta.marriagePolicy),
        titleAliases:  normalizeTitleAliases(data.titleAliases),
        members:       data.members       ?? [],
        relationships: data.relationships ?? [],
      }
    } catch {
      return {
        id: meta.id,
        name: meta.name,
        dateCalendar: meta.dateCalendar ?? 'solar',
        marriagePolicy: normalizeMarriagePolicy(meta.marriagePolicy),
        titleAliases: {},
        members: [],
        relationships: [],
      }
    }
  })

  const payload = JSON.stringify({ exportedAt: new Date().toISOString(), trees }, null, 2)
  const blob    = new Blob([payload], { type: 'application/json' })
  const url     = URL.createObjectURL(blob)
  const a       = document.createElement('a')
  a.href        = url
  a.download    = `族谱备份_${new Date().toLocaleDateString('zh-CN').replace(/\//g, '-')}.json`
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * 解析导入文件，返回无冲突和有冲突的 tree 列表。
 * @param {string} jsonText
 * @param {{ trees: { id }[] }} treeListStore
 * @returns {{ toImport: object[], conflicts: object[] }}
 */
export function parseImportFile(jsonText, treeListStore) {
  const payload = JSON.parse(jsonText)
  if (!Array.isArray(payload?.trees) || payload.trees.length === 0) {
    throw new Error('无效的族谱数据文件')
  }

  const unsupported = payload.trees.some(t =>
    (t.relationships ?? []).some(r => !RELATION_TYPES.has(r?.relationType)),
  )
  if (unsupported) throw new Error('该备份来自旧版本，关系格式已不再支持，无法导入')

  const localIds  = new Set(treeListStore.trees.map(t => t.id))
  const toImport  = []
  const conflicts = []

  for (const tree of payload.trees) {
    const entry = {
      id:            tree.id ?? null,
      name:          tree.name ?? '导入的族谱',
      dateCalendar:  tree.dateCalendar === 'lunar' ? 'lunar' : 'solar',
      marriagePolicy: normalizeMarriagePolicy(tree.marriagePolicy),
      titleAliases:  normalizeTitleAliases(tree.titleAliases),
      members:       tree.members       ?? [],
      relationships: tree.relationships ?? [],
    }
    if (entry.id && localIds.has(entry.id)) {
      conflicts.push(entry)
    } else {
      toImport.push(entry)
    }
  }

  return { toImport, conflicts }
}

/**
 * 挑选一个不与同账号现有族谱重名的名称。
 *
 * 导入不能因为重名就失败：数据库有 trees_user_name_unique，导入的备份往往
 * 与本地已有族谱同名（甚至就是它自己的备份）。这里按「名称(导入)」「名称(导入 2)」
 * 的顺序找一个空位，保证导入出来的树能正常上云。
 *
 * @param {string} base 期望名称
 * @param {{ hasTreeNameConflict?: Function }} treeListStore
 * @param {string|null} ownerUserId 归属账号；草稿传 null 时不判重
 */
export function uniqueTreeName(base, treeListStore, ownerUserId) {
  const name = String(base ?? '').trim() || '导入的族谱'
  if (!ownerUserId || typeof treeListStore.hasTreeNameConflict !== 'function') return name
  const taken = (n) => treeListStore.hasTreeNameConflict(n, { ownerUserId })
  if (!taken(name)) return name
  let candidate = `${name}(导入)`
  let i = 2
  while (taken(candidate)) {
    candidate = `${name}(导入 ${i})`
    i += 1
  }
  return candidate
}

/**
 * 将单棵 tree 数据写入本地。
 * @param {object} tree - { id, name, dateCalendar?, marriagePolicy?, titleAliases, members, relationships }
 * @param {{ trees: { id }[], createTree: Function, updateTreeSettings: Function }} treeListStore
 * @param {'new'|'overwrite'|'duplicate'} mode
 * @param {{ ownerUserId?: string|null }} [options] 新树的归属账号；未登录传 null（视为草稿）
 * @returns {{ id: string, name: string }}
 */
export function applyImport(tree, treeListStore, mode, { ownerUserId = null } = {}) {
  const dateCalendar = tree.dateCalendar === 'lunar' ? 'lunar' : 'solar'
  const marriagePolicy = normalizeMarriagePolicy(tree.marriagePolicy)
  // 注意：ownerUserId 只用于「新建」时决定归属，不放进 settings。
  // overwrite 要沿用本地已有树的归属，不能被本次导入改写。
  const settings = { dateCalendar, marriagePolicy }
  const data = JSON.stringify({
    titleAliases:  normalizeTitleAliases(tree.titleAliases),
    members:       tree.members,
    relationships: tree.relationships,
  })

  if (mode === 'overwrite') {
    localStorage.setItem(`zu_pu_tree_${tree.id}`, data)
    treeListStore.updateTreeSettings(tree.id, { name: tree.name, ...settings })
    // 覆盖本地已有树时沿用它原本的归属，不因本次导入改变
    return { id: tree.id, name: tree.name }
  }

  if (mode === 'duplicate') {
    const dupeName = uniqueTreeName(`${tree.name}(导入)`, treeListStore, ownerUserId)
    const newId = treeListStore.createTree(dupeName, { ...settings, ownerUserId })
    localStorage.setItem(`zu_pu_tree_${newId}`, data)
    return { id: newId, name: dupeName }
  }

  // mode === 'new'：总是生成新 id。保留文件里的原 id 会与其他账号已上云的同 id 族谱冲突，导致同步被拒
  const newName = uniqueTreeName(tree.name, treeListStore, ownerUserId)
  const newId = treeListStore.createTree(newName, { ...settings, ownerUserId })
  localStorage.setItem(`zu_pu_tree_${newId}`, data)
  return { id: newId, name: newName }
}
