import { ElMessageBox } from 'element-plus'

/**
 * 同步冲突选择：确认 = 用云端，取消 = 用本机，关闭 = 稍后。
 *
 * 只服务 owner（正式树唯一的发布者）。协作者没有发布通道，
 * 他们的冲突走「先合并再提交」，不经过这里。
 *
 * 交互约定（文案不重复按钮含义）：
 *   - 标题只说明「发生了什么」，不放操作动词
 *   - 正文只说「两个选项各自会怎样」，不解释原理
 *   - 「关闭」始终等于「稍后」，由按钮右侧的 × 承担，正文不再赘述
 *
 * @returns {'pull' | 'push' | 'defer'}
 */
export async function askSyncConflict({
  title = '云端与本机不一致',
  message,
  pullText = '用云端',
  pushText = '用本机',
} = {}) {
  try {
    await ElMessageBox.confirm(message, title, {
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
