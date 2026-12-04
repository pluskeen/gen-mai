import { ElMessageBox } from 'element-plus'

/**
 * 同步冲突选择：确认=用云端，取消=用本地，关闭=稍后。
 * @returns {'pull' | 'push' | 'defer'}
 */
export async function askSyncConflict({
  title = '数据冲突',
  message,
  pullText = '使用云端',
  pushText = '使用本地',
} = {}) {
  const tip = `${message}\n\n关闭对话框可稍后处理。`
  try {
    await ElMessageBox.confirm(tip, title, {
      confirmButtonText: pullText,
      cancelButtonText: pushText,
      distinguishCancelAndClose: true,
      type: 'warning',
      closeOnClickModal: false,
    })
    return 'pull'
  } catch (action) {
    if (action === 'cancel') return 'push'
    return 'defer'
  }
}
