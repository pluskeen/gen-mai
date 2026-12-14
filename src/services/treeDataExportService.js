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
    const newId = treeListStore.createTree(`${tree.name}(导入)`, { ...settings, ownerUserId })
    localStorage.setItem(`zu_pu_tree_${newId}`, data)
    return { id: newId, name: `${tree.name}(导入)` }
  }

  // mode === 'new'：总是生成新 id。保留文件里的原 id 会与其他账号已上云的同 id 族谱冲突，导致同步被拒
  const newId = treeListStore.createTree(tree.name, { ...settings, ownerUserId })
  localStorage.setItem(`zu_pu_tree_${newId}`, data)
  return { id: newId, name: tree.name }
}
