import { ElMessage, ElMessageBox } from 'element-plus'
import { markLocalCloudDirty } from '../services/cloudDirty'
import { dropLocalReviewDecisions } from '../services/localReviewDecisions'
import { applyImport, parseImportFile } from '../services/treeDataExportService'
import { useAuthStore } from '../stores/authStore'
import { useChangeReviewStore } from '../stores/changeReviewStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useTreeStore } from '../stores/treeStore'

/**
 * 「新建族谱 / 导入族谱」的统一入口。
 *
 * 这两个动作原本只写在 TreeSwitcher 的下拉面板里，空状态引导页需要同样的能力，
 * 因此抽到这里复用：两处都调用同一份实现，避免「空状态能建树但导入行为不一致」。
 *
 * 建出的树会写入 ownerUserId：
 *   - 已登录 → 当前账号（这棵树已归属，退出登录时会上传后清理）
 *   - 未登录 → null（草稿，不属于任何账号，下次登录时才询问是否加入）
 *
 * @returns {{ promptCreateTree: () => Promise<string|null>, importFromFile: (file: File) => Promise<string[]|null> }}
 */
export function useTreeActions() {
  const treeListStore = useTreeListStore()
  const treeStore = useTreeStore()
  const authStore = useAuthStore()
  const changeReviewStore = useChangeReviewStore()

  /** 当前登录账号 id；未登录为 null（建出的树即为草稿） */
  function currentOwnerId() {
    return authStore.isLoggedIn ? authStore.userId : null
  }

  /**
   * 弹输入框建树，成功后返回新树 id；用户取消返回 null。
   * 名称留空一律视为取消，不建无名树。
   */
  async function promptCreateTree() {
    try {
      const ownerUserId = currentOwnerId()
      const { value: name } = await ElMessageBox.prompt('请输入族谱名称', '新建族谱', {
        confirmButtonText: '创建',
        cancelButtonText: '取消',
        inputValue: `族谱 ${treeListStore.trees.length + 1}`,
        // 同账号重名在输入框就拦住：数据库有 trees_user_name_unique，晚了会等到同步才报错
        inputValidator: (v) => {
          const trimmed = String(v ?? '').trim()
          if (!trimmed) return '名称不能为空'
          if (treeListStore.hasTreeNameConflict(trimmed, { ownerUserId })) {
            return '已有同名族谱，请换一个名称'
          }
          return true
        },
      })
      const id = treeListStore.createTree(name.trim(), { ownerUserId })
      treeListStore.switchTree(id)
      return id
    } catch {
      return null
    }
  }

  /**
   * 导入备份文件，返回导入成功的树 id 列表；全部取消/失败返回 null。
   * 同名的已有族谱逐棵询问「覆盖本地 / 另存副本」。
   */
  async function importFromFile(file) {
    if (!file) return null
    try {
      const text = await file.text()
      // 导入的树同样按当前登录状态决定归属：登录中视为已归属，未登录则是草稿
      const { toImport, conflicts } = parseImportFile(text, treeListStore)

      const results = []

      // 无冲突的直接导入
      for (const tree of toImport) {
        results.push(applyImport(tree, treeListStore, 'new', { ownerUserId: currentOwnerId() }))
      }

      // 有冲突的逐个询问用户
      for (const tree of conflicts) {
        try {
          await ElMessageBox.confirm(
            `「${tree.name}」在本地已存在，如何处理？`,
            '导入冲突',
            {
              confirmButtonText: '覆盖本地',
              cancelButtonText: '另存副本',
              distinguishCancelAndClose: true,
              type: 'warning',
            },
          )
          results.push(applyImport(tree, treeListStore, 'overwrite', { ownerUserId: currentOwnerId() }))
          // 覆盖导入 = 整树替换本地内容：本机「已接受、待同步」的内容已被冲掉，
          // 两份清单必须一起作废，否则下次同步会把那些包标成 accepted 而正式版里没有内容。
          // 同时标脏，让登录同步把这棵树补推上云（覆盖不会经过编辑 watcher）。
          dropLocalReviewDecisions(tree.id)
          changeReviewStore.noteLocalDecisionsChanged()
          markLocalCloudDirty(tree.id)
          // 覆盖的正是画布上的树时，内存还停在旧内容：
          // 不重载的话，下一次落盘会把刚导入的数据整树冲回旧版本。
          if (treeStore.loadedTreeId === tree.id) treeStore.loadTree(tree.id)
        } catch (action) {
          if (action === 'cancel') {
            results.push(applyImport(tree, treeListStore, 'duplicate', { ownerUserId: currentOwnerId() }))
          }
          // close = 跳过
        }
      }

      if (results.length === 0) return null
      treeListStore.switchTree(results[0].id)
      ElMessage.success(`成功导入 ${results.length} 个族谱`)
      return results.map((r) => r.id)
    } catch (err) {
      ElMessage.error('导入失败：' + (err?.message ?? '文件格式错误'))
      return null
    }
  }

  return { promptCreateTree, importFromFile }
}
