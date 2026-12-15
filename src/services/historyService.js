/**
 * historyService.js
 * 轻量化操作历史（快照栈）。
 *
 * 每棵树的历史存储在 localStorage['zu_pu_history_{treeId}']，
 * 格式为 JSON 数组（最新在前），最多保留 MAX 条。
 *
 * 快照语义（操作前）：
 *   每条记录保存「该操作发生之前」的整图，描述为即将发生的操作。
 *   恢复某条 = 撤销该操作（回到操作前状态）。
 *
 * 只服务用户自己的本地撤销，与云同步无关：
 *   协作者的改动走变更包，owner 的覆盖由破坏性收缩拦截把关，
 *   都不再需要「覆盖前自动备份」。
 *
 * 快照结构：
 *   { ts: string, desc: string, members: any[], relationships: any[], titleAliases: Record<string, string> }
 */

const MAX = 10

/** 暂停记史（恢复历史、试跑写入等场景），支持嵌套 */
let pauseDepth = 0

export function pauseHistory() {
  pauseDepth += 1
}

export function resumeHistory() {
  pauseDepth = Math.max(0, pauseDepth - 1)
}

export function isHistoryPaused() {
  return pauseDepth > 0
}

/** 测试用：重置暂停计数 */
export function resetHistoryPauseForTests() {
  pauseDepth = 0
}

function storageKey(treeId) {
  return `zu_pu_history_${treeId}`
}

/**
 * 获取指定族谱的所有快照（最新在前）
 * @returns {Array}
 */
export function getSnapshots(treeId) {
  try {
    return JSON.parse(localStorage.getItem(storageKey(treeId)) ?? '[]')
  } catch {
    return []
  }
}

/**
 * 压入一条「操作前」快照，并自动裁剪超出 MAX 的旧条目
 * @param {string} treeId
 * @param {string} desc  - 操作描述，如"删除成员 张三"
 * @param {{ members: any[], relationships: any[], titleAliases: Record<string, string> }} state - 操作发生前的状态
 */
export function pushSnapshot(treeId, desc, state) {
  if (isHistoryPaused()) return
  const list = getSnapshots(treeId)
  list.unshift({
    ts:            new Date().toISOString(),
    desc:          desc || '数据变更',
    members:       JSON.parse(JSON.stringify(state.members ?? [])),
    relationships: JSON.parse(JSON.stringify(state.relationships ?? [])),
    titleAliases:  state.titleAliases && typeof state.titleAliases === 'object' && !Array.isArray(state.titleAliases)
      ? { ...state.titleAliases }
      : {},
  })
  localStorage.setItem(storageKey(treeId), JSON.stringify(list.slice(0, MAX)))
}

/**
 * 清除指定族谱的全部历史记录
 */
export function clearHistory(treeId) {
  localStorage.removeItem(storageKey(treeId))
}

/** 未上传本地数据的摘要（用于冲突提示） */
export function localDataSummary(treeId) {
  try {
    const raw = localStorage.getItem(`zu_pu_tree_${treeId}`)
    if (!raw) return { members: 0, relationships: 0 }
    const fd = JSON.parse(raw)
    return {
      members:       Array.isArray(fd?.members) ? fd.members.length : 0,
      relationships: Array.isArray(fd?.relationships) ? fd.relationships.length : 0,
    }
  } catch {
    return { members: 0, relationships: 0 }
  }
}
