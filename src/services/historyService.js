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

/**
 * 「拉取云端」覆盖本地前，把本地现状压入操作历史，避免未上传改动被静默丢弃。
 *
 * 非 owner 协作者的冲突处理只提供「使用云端」，没有强制推送通道；
 * 一旦误点，本地未同步的改动就永久丢失（曾把 39 人覆盖成 1 人）。
 * 这里复用既有历史栈：覆盖前自动入栈，用户可在「操作历史」里一键恢复。
 *
 * @param {string} treeId
 * @param {{ members: any[], relationships: any[], titleAliases: Record<string,string> }} incoming 即将写入的云端数据
 * @returns {{ backedUp: boolean, members: number, relationships: number }}
 */
export function backupBeforeOverwrite(treeId, incoming) {
  const summary = localDataSummary(treeId)
  if (summary.members === 0 && summary.relationships === 0) {
    return { backedUp: false, ...summary }
  }
  let local
  try {
    local = JSON.parse(localStorage.getItem(`zu_pu_tree_${treeId}`) ?? '{}')
  } catch {
    return { backedUp: false, ...summary }
  }
  const localRels = Array.isArray(local?.relationships) ? local.relationships : []
  const localMembers = Array.isArray(local?.members) ? local.members : []

  // 与云端内容一致时无需备份，避免把历史栈刷满无意义条目
  const same =
    JSON.stringify(localMembers) === JSON.stringify(incoming?.members ?? []) &&
    JSON.stringify(localRels) === JSON.stringify(incoming?.relationships ?? [])
  if (same) return { backedUp: false, ...summary }

  // 注意：这里必须绕开 pauseHistory（恢复历史 / 试跑时不会暂停同步），
  // 直接写栈，保证「覆盖前一定有备份」这一语义不被外部暂停状态破坏。
  const list = getSnapshots(treeId)
  list.unshift({
    ts:            new Date().toISOString(),
    desc:          '拉取云端前的本地备份',
    members:       JSON.parse(JSON.stringify(localMembers)),
    relationships: JSON.parse(JSON.stringify(localRels)),
    titleAliases:  local?.titleAliases && typeof local.titleAliases === 'object' && !Array.isArray(local.titleAliases)
      ? { ...local.titleAliases }
      : {},
  })
  localStorage.setItem(storageKey(treeId), JSON.stringify(list.slice(0, MAX)))

  return {
    backedUp:  true,
    members:   localMembers.length,
    relationships: localRels.length,
  }
}
