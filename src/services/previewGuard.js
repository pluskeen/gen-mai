/**
 * previewGuard.js
 * 提交包预览期间的「写路径隔离」。
 *
 * 预览会把整包变更临时写进 treeStore 作展示，但：
 *   - 不能落 localStorage（否则刷新后正式副本被预览污染）
 *   - 不能进操作历史（预览不算用户编辑，撤销栈不该出现它）
 *   - 不能触发 push_tree（否则把没审过的内容推成正式版）
 *
 * useCloudSync 的 watcher 读这里的一次性标记。
 * 预览结束还原快照时 watcher 仍会再跑一次；用 suppression 吃掉那一次同步，
 * 避免「还原后又推了一次内容相同但版本号前进的树」，把审合的对齐基准弄脏。
 */

/** 正在预览的树 id；null = 没有预览 */
let previewingId = null
/** 预览结束后需要跳过一次云同步的树 id */
let suppressSyncId = null

export function beginPreview(treeId) {
  previewingId = treeId ?? null
}

/** 结束预览：下一次该树的 watcher 只落盘、不同步 */
export function endPreview(treeId) {
  if (previewingId !== null && treeId && previewingId !== treeId) return
  suppressSyncId = previewingId
  previewingId = null
}

export function previewingTreeId() {
  return previewingId
}

export function isPreviewActive(treeId) {
  return Boolean(treeId) && previewingId === treeId
}

/** 取出并清空「这次同步要跳过」的标记（一次性消费） */
export function consumePreviewSyncSuppression(treeId) {
  if (!treeId || suppressSyncId !== treeId) return false
  suppressSyncId = null
  return true
}

/** 测试用：清空两个标记 */
export function resetPreviewGuardForTests() {
  previewingId = null
  suppressSyncId = null
}
