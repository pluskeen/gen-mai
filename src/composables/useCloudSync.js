import { ElMessage, ElMessageBox } from 'element-plus'
import { watch } from 'vue'
import { pushSnapshot } from '../services/historyService'
import { fetchCloudTrees, getCloudUpdatedAt, getLocalCloudTs, pullTree, pushTree, setLocalCloudTs, SyncConflictError } from '../services/syncService'
import { useAuthStore } from '../stores/authStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useTreeStore } from '../stores/treeStore'

/**
 * 多族谱云同步编排：切换族谱/登录状态/数据变更时决定何时 push/pull，以及冲突处理。
 * 底层网络/映射逻辑在 services/syncService.js，这里只负责“什么时候调用”。
 * onTreeChanged：族谱数据被（重新）加载到内存后调用一次，供调用方触发 fitView 等视图效果。
 */
export function useCloudSync({ onTreeChanged } = {}) {
  const treeStore = useTreeStore()
  const treeListStore = useTreeListStore()
  const authStore = useAuthStore()

  // ── 云同步核心函数 ─────────────────────────────────────────
  async function syncToCloud(treeId, force = false) {
    if (!authStore.isLoggedIn || !treeId) return
    const tree = treeListStore.trees.find(t => t.id === treeId)
    if (!tree) return
    const localTs = getLocalCloudTs(treeId)
    authStore.setSyncing()
    try {
      // 非强制模式下把本地记录的时间戳作为乐观锁基准传给 pushTree，
      // 由数据库层的条件更新原子判定"检测"与"写入"之间是否被其他设备抢先推送，
      // 避免应用层"先查时间戳再异步推送"两步之间的竞态窗口。
      const { updatedAt } = await pushTree(treeId, authStore.userId, tree.name, {
        members:       treeStore.members,
        relationships: treeStore.relationships,
        kinshipMode:   treeStore.kinshipMode,
      }, force ? null : localTs)
      setLocalCloudTs(treeId, updatedAt)
      authStore.setSyncSuccess()
    } catch (e) {
      if (e instanceof SyncConflictError) {
        authStore.setSyncConflict()
      } else {
        authStore.setSyncError(e.message ?? '同步失败')
        console.error('[Sync]', e)
      }
    }
  }

  async function handlePullFromCloud(treeId) {
    try {
      const data = await pullTree(treeId)
      localStorage.setItem(`zu_pu_tree_${treeId}`, JSON.stringify({
        members:       data.members,
        relationships: data.relationships,
        kinshipMode:   data.kinshipMode ?? 'default',
      }))
      setLocalCloudTs(treeId, data.updatedAt)
      treeStore.loadTree(treeId)
      onTreeChanged?.()
      ElMessage.success('已拉取云端最新数据')
    } catch (e) {
      ElMessage.error('拉取失败：' + (e.message ?? ''))
    }
  }

  async function handleManualSync() {
    const treeId = treeListStore.activeTreeId
    if (!treeId) return
    treeStore.saveTree(treeId)
    // 冲突检测
    try {
      const cloudTs = await getCloudUpdatedAt(treeId)
      const localTs = getLocalCloudTs(treeId)
      if (cloudTs && localTs && new Date(cloudTs) > new Date(localTs)) {
        try {
          await ElMessageBox.confirm(
            '检测到云端数据比本地更新，如何处理？',
            '数据冲突',
            {
              confirmButtonText: '拉取云端（覆盖本地）',
              cancelButtonText:  '强制推送（覆盖云端）',
              distinguishCancelAndClose: true,
              type: 'warning',
            }
          )
          await handlePullFromCloud(treeId)
        } catch (action) {
          if (action === 'cancel') {
            await syncToCloud(treeId, true)
            if (authStore.syncStatus === 'success') ElMessage.success('已强制推送到云端')
            else if (authStore.syncStatus === 'error') ElMessage.error('同步失败：' + authStore.syncError)
          }
        }
        return
      }
    } catch { /* 网络问题，直接同步 */ }
    await syncToCloud(treeId, true)
    if (authStore.syncStatus === 'success') ElMessage.success('已同步到云端')
    else if (authStore.syncStatus === 'error') ElMessage.error('同步失败：' + authStore.syncError)
  }

  // ── 切换族谱：先本地加载（快速响应），已登录则异步从云端覆盖 ──
  watch(
    () => treeListStore.activeTreeId,
    async (newId, oldId) => {
      if (oldId && treeListStore.trees.some(t => t.id === oldId)) treeStore.saveTree(oldId)
      if (!newId) return
      // 先本地加载，立即可见
      treeStore.loadTree(newId)
      onTreeChanged?.()
      // 已登录则按时间戳判断是否需要从云端拉取
      if (authStore.isLoggedIn) {
        try {
          const cloudTs = await getCloudUpdatedAt(newId)
          if (!cloudTs) return  // 云端无此 tree（本地独有），不 pull
          const localTs = getLocalCloudTs(newId)
          if (!localTs || new Date(cloudTs) > new Date(localTs)) {
            const data = await pullTree(newId)
            localStorage.setItem(`zu_pu_tree_${newId}`, JSON.stringify({
              members:       data.members,
              relationships: data.relationships,
              kinshipMode:   data.kinshipMode ?? 'default',
            }))
            setLocalCloudTs(newId, data.updatedAt)
            treeStore.loadTree(newId)
            onTreeChanged?.()
          }
        } catch (e) {
          console.warn('[pullTree on switch]', e)
        }
      }
    }
  )

  // ── 登录后完整同步策略 ─────────────────────────────────────
  watch(
    () => authStore.isLoggedIn,
    async (loggedIn) => {
      if (!loggedIn) return
      try {
        const cloudTrees = await fetchCloudTrees(authStore.userId)
        const cloudMap   = new Map(cloudTrees.map(ct => [ct.id, ct]))
        const localIds   = new Set(treeListStore.trees.map(t => t.id))
        let   activeNeedsReload = false

        // A. 本地独有 → push 到云端
        for (const t of treeListStore.trees) {
          if (cloudMap.has(t.id)) continue
          try {
            const raw = localStorage.getItem(`zu_pu_tree_${t.id}`)
            const fd  = raw ? JSON.parse(raw) : { members: [], relationships: [], kinshipMode: 'default' }
            const { updatedAt } = await pushTree(t.id, authStore.userId, t.name, fd)
            setLocalCloudTs(t.id, updatedAt)
          } catch (e) { console.warn('[login sync] push local-only tree', t.id, e) }
        }

        // B. 云端独有 → pull 到本地
        for (const ct of cloudTrees) {
          if (localIds.has(ct.id)) continue
          treeListStore.addTreeIfAbsent(ct.id, ct.name, ct.created_at)
          try {
            const data = await pullTree(ct.id)
            localStorage.setItem(`zu_pu_tree_${ct.id}`, JSON.stringify({
              members: data.members, relationships: data.relationships, kinshipMode: data.kinshipMode ?? 'default',
            }))
            setLocalCloudTs(ct.id, data.updatedAt)
          } catch (e) { console.warn('[login sync] pull cloud-only tree', ct.id, e) }
        }

        // C. 两边都有 → 按时间戳决定方向，无 cloud_ts 则提示用户
        for (const ct of cloudTrees) {
          if (!localIds.has(ct.id)) continue
          const localTs = getLocalCloudTs(ct.id)
          if (!localTs) {
            // 本地从未同步过，提示用户选择
            const treeName = treeListStore.trees.find(t => t.id === ct.id)?.name ?? ct.name
            try {
              await ElMessageBox.confirm(
                `「${treeName}」在本地和云端都有数据，且从未同步过，请选择保留哪份数据。`,
                '数据冲突',
                {
                  confirmButtonText: '使用云端数据',
                  cancelButtonText:  '保留本地数据',
                  distinguishCancelAndClose: true,
                  type: 'warning',
                }
              )
              // 用户选云端
              const data = await pullTree(ct.id)
              localStorage.setItem(`zu_pu_tree_${ct.id}`, JSON.stringify({
                members: data.members, relationships: data.relationships, kinshipMode: data.kinshipMode ?? 'default',
              }))
              setLocalCloudTs(ct.id, data.updatedAt)
              if (ct.id === treeListStore.activeTreeId) activeNeedsReload = true
            } catch (action) {
              if (action === 'cancel') {
                // 用户选本地 → push 覆盖云端
                try {
                  const raw = localStorage.getItem(`zu_pu_tree_${ct.id}`)
                  const fd  = raw ? JSON.parse(raw) : { members: [], relationships: [], kinshipMode: 'default' }
                  const { updatedAt } = await pushTree(ct.id, authStore.userId, ct.name, fd)
                  setLocalCloudTs(ct.id, updatedAt)
                } catch (e) { console.warn('[login sync] force push on conflict', ct.id, e) }
              }
              // close 或其他异常 → 跳过，不操作
            }
          } else if (new Date(ct.updated_at) > new Date(localTs)) {
            // 云端更新 → pull 覆盖本地
            try {
              const data = await pullTree(ct.id)
              localStorage.setItem(`zu_pu_tree_${ct.id}`, JSON.stringify({
                members: data.members, relationships: data.relationships, kinshipMode: data.kinshipMode ?? 'default',
              }))
              setLocalCloudTs(ct.id, data.updatedAt)
              if (ct.id === treeListStore.activeTreeId) activeNeedsReload = true
            } catch (e) { console.warn('[login sync] pull updated tree', ct.id, e) }
          }
          // 否则本地更新或相同，不操作，下次编辑时会自动 push
        }

        // 如果 activeTree 数据被更新，重新加载到内存
        if (activeNeedsReload && treeListStore.activeTreeId) {
          treeStore.loadTree(treeListStore.activeTreeId)
          onTreeChanged?.()
        }
      } catch (e) {
        console.error('[login sync]', e)
      }
    }
  )

  // ── 数据变更自动保存（防抖 500ms）+ 自动云同步 ───────────
  let _saveTimer = null
  watch(
    () => [treeStore.members, treeStore.relationships, treeStore.kinshipMode],
    () => {
      const treeId = treeListStore.activeTreeId
      if (!treeId) return
      clearTimeout(_saveTimer)
      _saveTimer = setTimeout(async () => {
        const desc = treeStore.consumeActionDesc()
        if (desc) {
          pushSnapshot(treeId, desc, {
            members:       treeStore.members,
            relationships: treeStore.relationships,
            kinshipMode:   treeStore.kinshipMode,
          })
        }
        treeStore.saveTree(treeId)
        if (authStore.isLoggedIn) await syncToCloud(treeId)
      }, 500)
    },
    { deep: true }
  )

  return {
    handleManualSync,
  }
}
