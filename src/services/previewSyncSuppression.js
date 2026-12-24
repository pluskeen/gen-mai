/**
 * previewSyncSuppression.js
 * 预览结束后「跳过一次云端同步」的一次性标记。
 *
 * 为什么需要它：预览会把整包变更临时写进 treeStore 作展示，但
 *   - 不能落 localStorage（否则刷新后正式副本被预览污染）
 *   - 不能进操作历史（预览不算用户编辑，撤销栈不该出现它）
 *   - 不能触发 push_tree（否则把没审过的内容推成正式版）
 * 前三条由 useCloudSync 的 watcher 判定「是否正在预览」直接拦住。
 * 取消预览时的还原又是一次树变更，那一次也要跳过——否则会推一次
 * 内容不变、版本号却前进的树，把审合的对齐基准弄脏。
 *
 * 「哪棵树正在预览」不在这里：唯一真相是 changeReviewStore.previewTreeId
 * （读它用 store.previewFor(treeId)）。这里只负责还原之后的那一次抑制，
 * 避免同一件事存两份、其中一份忘了清。
 */
/** 需要跳过一次云同步的树 id；null = 没有待消费的抑制 */
let suppressSyncId = null

/** 预览结束（还原快照之后调用）：下一次该树的 watcher 只落盘、不同步 */
export function markPreviewEnded(treeId) {
  if (!treeId) return
  suppressSyncId = treeId
}

/** 取出并清空「这次同步要跳过」的标记（一次性消费） */
export function consumePreviewSyncSuppression(treeId) {
  if (!treeId || suppressSyncId !== treeId) return false
  suppressSyncId = null
  return true
}

/** 测试用：清空标记 */
export function resetPreviewSyncSuppressionForTests() {
  suppressSyncId = null
}

/**
 * 退出预览的唯一入口：还原快照 → 记下抑制标记 → 清预览态。
 *
 * 三个动作必须成套，缺一个就会出问题：
 *   · 不还原 → 临时图留在 state 里，被当成真实内容
 *   · 不记抑制 → 还原这一轮 watcher 会推一次空改动上云
 *   · 不清状态 → 画布永远只读、状态条一直显示「预览中」
 *
 * 卸载页面、切树、点「取消预览」都走这里，避免各写一遍各漏一步。
 *
 * 还原刻意**不设** treeStore.programmaticLoad：那会让 watcher 走
 * 「程序性装载」分支提前返回，抑制标记没人消费，反而把下一次真实编辑吞掉。
 * 这里交给抑制标记拦住还原这一轮（不落盘也不推云），落盘内容本来就是还原后的值。
 *
 * @param {{ treeStore: object, reviewStore: object }} deps
 * @param {{ treeId: string, snapshot: object|null }} params
 * @returns {{ restored: boolean }}
 */
export function exitPreview({ treeStore, reviewStore }, { treeId, snapshot }) {
  const owned = reviewStore.previewTreeId
  const id = treeId ?? owned

  // 只有「要还原的那棵树」就是快照所属的那棵才写回去，
  // 否则会把 A 树的快照套到 B 树上（内存只装得下一棵树，§4.7）
  let restored = false
  if (id && owned === id && snapshot) {
    treeStore.restorePreviewSnapshot(snapshot)
    restored = true
  }

  if (restored || owned) markPreviewEnded(id)
  reviewStore.clearPreview()
  return { restored }
}
