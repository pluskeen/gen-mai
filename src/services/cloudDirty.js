/**
 * owner 本机「已落盘、尚未推上云」标记。
 *
 * 关页 / 切后台只做本地落盘，防抖推送可能来不及发出。
 * 下次登录若只比 updated_at，会对齐成功却把这些改动留在本机。
 * 有编辑就记下脏标记；推送或拉取成功后再清掉。
 */

const PREFIX = 'zu_pu_cloud_dirty_'

function key(treeId) {
  return `${PREFIX}${treeId}`
}

export function isLocalCloudDirty(treeId) {
  if (!treeId) return false
  return localStorage.getItem(key(treeId)) === '1'
}

export function markLocalCloudDirty(treeId) {
  if (!treeId) return
  localStorage.setItem(key(treeId), '1')
}

export function clearLocalCloudDirty(treeId) {
  if (!treeId) return
  localStorage.removeItem(key(treeId))
}
