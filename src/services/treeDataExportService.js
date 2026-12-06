/**
 * 族谱 JSON 数据导入 / 导出。
 *
 * 导出：{ exportedAt, trees: [{ id, name, dateCalendar, marriagePolicy, kinshipMode, members, relationships }] }
 * 导入冲突策略：skip | overwrite | duplicate（由调用方决策）。
 * members 可含 birthDateLunar / deathDateLunar（农历原文兜底，本地/导出保留）。
 * relationships 可含 attrs（婚序、名分、另一方亲生父母），旧文件缺失时由加载归一化补齐。
 */
import { normalizeMarriagePolicy } from '../config/relationTypes'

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
        kinshipMode:   data.kinshipMode   ?? 'default',
        members:       data.members       ?? [],
        relationships: data.relationships ?? [],
      }
    } catch {
      return {
        id: meta.id,
        name: meta.name,
        dateCalendar: meta.dateCalendar ?? 'solar',
        marriagePolicy: normalizeMarriagePolicy(meta.marriagePolicy),
        kinshipMode: 'default',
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

  const localIds  = new Set(treeListStore.trees.map(t => t.id))
  const toImport  = []
  const conflicts = []

  for (const tree of payload.trees) {
    const entry = {
      id:            tree.id ?? null,
      name:          tree.name ?? '导入的族谱',
      dateCalendar:  tree.dateCalendar === 'lunar' ? 'lunar' : 'solar',
      marriagePolicy: normalizeMarriagePolicy(tree.marriagePolicy),
      kinshipMode:   tree.kinshipMode   ?? 'default',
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
 * 将单棵 tree 数据写入本地。
 * @param {object} tree - { id, name, dateCalendar?, marriagePolicy?, kinshipMode, members, relationships }
 * @param {{ trees: { id }[], createTree: Function, updateTreeSettings: Function, addTreeIfAbsent: Function }} treeListStore
 * @param {'new'|'overwrite'|'duplicate'} mode
 * @returns {{ id: string, name: string }}
 */
export function applyImport(tree, treeListStore, mode) {
  const dateCalendar = tree.dateCalendar === 'lunar' ? 'lunar' : 'solar'
  const marriagePolicy = normalizeMarriagePolicy(tree.marriagePolicy)
  const settings = { dateCalendar, marriagePolicy }
  const data = JSON.stringify({
    kinshipMode:   tree.kinshipMode,
    members:       tree.members,
    relationships: tree.relationships,
  })

  if (mode === 'overwrite') {
    localStorage.setItem(`zu_pu_tree_${tree.id}`, data)
    treeListStore.updateTreeSettings(tree.id, { name: tree.name, ...settings })
    return { id: tree.id, name: tree.name }
  }

  if (mode === 'duplicate') {
    const newId = treeListStore.createTree(`${tree.name}(导入)`, settings)
    localStorage.setItem(`zu_pu_tree_${newId}`, data)
    return { id: newId, name: `${tree.name}(导入)` }
  }

  // mode === 'new'：保留原始 ID
  if (tree.id) {
    // 原始 ID 有效，直接写入并注册到 treeListStore
    treeListStore.addTreeIfAbsent(tree.id, tree.name, new Date().toISOString(), settings)
    treeListStore.updateTreeSettings(tree.id, { name: tree.name, ...settings })
    localStorage.setItem(`zu_pu_tree_${tree.id}`, data)
    return { id: tree.id, name: tree.name }
  } else {
    // 旧格式文件无 ID，生成新 ID
    const newId = treeListStore.createTree(tree.name, settings)
    localStorage.setItem(`zu_pu_tree_${newId}`, data)
    return { id: newId, name: tree.name }
  }
}
