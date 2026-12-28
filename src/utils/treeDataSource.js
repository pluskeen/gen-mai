/**
 * 导出取数：决定读内存画布还是本机落盘副本。
 *
 * - 仅当 `loadedTreeId === treeId` 且不在变更预览态时读内存（含尚未落盘的编辑）；
 * - 变更预览是临时展示图、不落盘，预览态导出必须回退到 `zu_pu_tree_{treeId}` 正式副本；
 * - 其他情况（未激活树、切树瞬间内存仍是旧树、从没装载）也读落盘副本。
 */

/** 从 localStorage 读取某棵树的成员与关系；缺失或损坏时按空树处理 */
export function readStoredTreeGraph(treeId, storage) {
  if (!treeId) return { members: [], relationships: [] }
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null)
  if (!store || typeof store.getItem !== 'function') {
    return { members: [], relationships: [] }
  }
  try {
    const raw = store.getItem(`zu_pu_tree_${treeId}`)
    const data = raw ? JSON.parse(raw) : null
    return {
      members: Array.isArray(data?.members) ? data.members : [],
      relationships: Array.isArray(data?.relationships) ? data.relationships : [],
    }
  } catch {
    return { members: [], relationships: [] }
  }
}

/**
 * 解析导出 / 统计成员数所用的树数据。
 * @param {object} opts
 * @param {string|null} opts.treeId
 * @param {string|null} [opts.loadedTreeId]
 * @param {object[]} [opts.memoryMembers]
 * @param {object[]} [opts.memoryRelationships]
 * @param {boolean} [opts.previewing] - 该树是否正处于变更预览态
 * @param {{ getItem?: Function }} [opts.storage]
 * @returns {{ members: object[], relationships: object[] }}
 */
export function resolveExportGraph({
  treeId,
  loadedTreeId = null,
  memoryMembers = [],
  memoryRelationships = [],
  previewing = false,
  storage,
} = {}) {
  if (!treeId) return { members: [], relationships: [] }
  if (loadedTreeId === treeId && !previewing) {
    return {
      members: Array.isArray(memoryMembers) ? memoryMembers : [],
      relationships: Array.isArray(memoryRelationships) ? memoryRelationships : [],
    }
  }
  return readStoredTreeGraph(treeId, storage)
}
