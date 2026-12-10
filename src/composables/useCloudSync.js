import { ElMessage, ElMessageBox } from 'element-plus'
import { watch } from 'vue'
import { normalizeMarriagePolicy } from '../config/relationTypes'
import { isHistoryPaused, pushSnapshot } from '../services/historyService'
import { fetchCloudTrees, getCloudUpdatedAt, getLocalCloudTs, pullTree, pushTree, setLocalCloudTs, SyncConflictError, updateTreeMeta } from '../services/syncService'
import { useAuthStore } from '../stores/authStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useTreeStore } from '../stores/treeStore'
import { askSyncConflict } from './askSyncConflict'

/**
 * 多族谱云同步编排：切换族谱/登录状态/数据变更时决定何时 push/pull，以及冲突处理。
 * 底层网络/映射逻辑在 services/syncService.js，这里只负责“什么时候调用”。
 * onTreeChanged：族谱数据被（重新）加载到内存后调用一次，供调用方触发 fitView 等视图效果。
 */
export function useCloudSync({ onTreeChanged } = {}) {
  const treeStore = useTreeStore()
  const treeListStore = useTreeListStore()
  const authStore = useAuthStore()

  function dateCalendarOf(treeId) {
    const tree = treeListStore.trees.find(t => t.id === treeId)
    return tree?.dateCalendar === 'lunar' ? 'lunar' : 'solar'
  }

  function marriagePolicyOf(treeId) {
    return normalizeMarriagePolicy(treeListStore.trees.find(t => t.id === treeId)?.marriagePolicy)
  }

  /** 从 localStorage 读出族谱 payload，并补上 trees 表需要的 dateCalendar / marriagePolicy */
  function readFamilyData(treeId) {
    const raw = localStorage.getItem(`zu_pu_tree_${treeId}`)
    const fd = raw ? JSON.parse(raw) : { members: [], relationships: [], titleAliases: {} }
    return {
      members:        fd.members ?? [],
      relationships:  fd.relationships ?? [],
      titleAliases:   fd.titleAliases && typeof fd.titleAliases === 'object' && !Array.isArray(fd.titleAliases)
        ? fd.titleAliases
        : {},
      dateCalendar:   dateCalendarOf(treeId),
      marriagePolicy: marriagePolicyOf(treeId),
    }
  }

  function persistPulledTree(treeId, data) {
    localStorage.setItem(`zu_pu_tree_${treeId}`, JSON.stringify({
      members:       data.members,
      relationships: data.relationships,
      titleAliases:  data.titleAliases && typeof data.titleAliases === 'object' ? data.titleAliases : {},
    }))
    treeListStore.updateTreeSettings(treeId, {
      name: data.name,
      dateCalendar: data.dateCalendar === 'lunar' ? 'lunar' : 'solar',
      marriagePolicy: data.marriagePolicy,
    })
    setLocalCloudTs(treeId, data.updatedAt)
  }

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
      const { updatedAt } = await pushTree(treeId, tree.name, {
        members:       treeStore.members,
        relationships: treeStore.relationships,
        titleAliases:  treeStore.titleAliases,
        dateCalendar:  dateCalendarOf(treeId),
        marriagePolicy: marriagePolicyOf(treeId),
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

  async function applyCloudData(treeId, data, { toast = true } = {}) {
    persistPulledTree(treeId, data)
    if (treeId === treeListStore.activeTreeId) {
      treeStore.loadTree(treeId)
      onTreeChanged?.()
    }
    if (toast) ElMessage.success('已拉取云端最新数据')
  }

  async function handlePullFromCloud(treeId) {
    try {
      const data = await pullTree(treeId)
      await applyCloudData(treeId, data)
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
        const choice = await askSyncConflict({
          message: '检测到云端数据比本地更新，如何处理？',
          pullText: '拉取云端（覆盖本地）',
          pushText: '强制推送（覆盖云端）',
        })
        if (choice === 'pull') {
          await handlePullFromCloud(treeId)
        } else if (choice === 'push') {
          await syncToCloud(treeId, true)
          if (authStore.syncStatus === 'success') ElMessage.success('已强制推送到云端')
          else if (authStore.syncStatus === 'error') ElMessage.error('同步失败：' + authStore.syncError)
        } else {
          authStore.setSyncConflict()
          ElMessage.info('已取消，可稍后点同步处理')
        }
        return
      }
    } catch { /* 网络问题，直接同步 */ }
    await syncToCloud(treeId, true)
    if (authStore.syncStatus === 'success') ElMessage.success('已同步到云端')
    else if (authStore.syncStatus === 'error') ElMessage.error('同步失败：' + authStore.syncError)
    else if (authStore.syncStatus === 'conflict') {
      const choice = await askSyncConflict({
        message: '推送时发现云端已有更新，如何处理？',
        pullText: '拉取云端（覆盖本地）',
        pushText: '强制推送（覆盖云端）',
      })
      if (choice === 'pull') await handlePullFromCloud(treeId)
      else if (choice === 'push') {
        await syncToCloud(treeId, true)
        if (authStore.syncStatus === 'success') ElMessage.success('已强制推送到云端')
      }
    }
  }

  // ── 切换族谱：先本地加载；云端更新时询问，避免静默覆盖 ──
  watch(
    () => treeListStore.activeTreeId,
    async (newId, oldId) => {
      if (oldId && treeListStore.trees.some(t => t.id === oldId)) treeStore.saveTree(oldId)
      if (!newId) return
      // 先本地加载，立即可见
      treeStore.loadTree(newId)
      onTreeChanged?.()
      if (!authStore.isLoggedIn) return
      try {
        const cloudTs = await getCloudUpdatedAt(newId)
        if (!cloudTs) return  // 云端无此 tree（本地独有），不 pull
        const localTs = getLocalCloudTs(newId)
        if (localTs && !(new Date(cloudTs) > new Date(localTs))) return

        const treeName = treeListStore.trees.find(t => t.id === newId)?.name ?? '当前族谱'
        const choice = await askSyncConflict({
          message: localTs
            ? `「${treeName}」云端有更新。拉取将覆盖本地数据。`
            : `「${treeName}」云端已有数据，本地尚未同步过。拉取将用云端覆盖本地。`,
          pullText: '拉取云端',
          pushText: '保留本地',
        })
        if (choice === 'pull') {
          const data = await pullTree(newId)
          await applyCloudData(newId, data)
        } else if (choice === 'push' && !localTs) {
          // 从未同步：保留本地 → 推到云端
          const fd = readFamilyData(newId)
          const { updatedAt } = await pushTree(newId, treeName, fd)
          setLocalCloudTs(newId, updatedAt)
          ElMessage.success('已保留本地并推送到云端')
        } else if (choice === 'push') {
          ElMessage.info('已保留本地数据，编辑后会尝试同步')
        }
        // defer：稍后，保持本地视图
      } catch (e) {
        console.warn('[pullTree on switch]', e)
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

        // A. 本地独有 → 征得同意后再 push
        const localOnly = treeListStore.trees.filter(t => !cloudMap.has(t.id))
        if (localOnly.length > 0) {
          const names = localOnly.map(t => `「${t.name}」`).join('、')
          try {
            await ElMessageBox.confirm(
              `本地有 ${localOnly.length} 个尚未上传的族谱（${names}）。是否上传到当前账号？`,
              '上传本地族谱',
              {
                confirmButtonText: '上传到云端',
                cancelButtonText: '暂不上传',
                type: 'info',
              }
            )
            for (const t of localOnly) {
              try {
                const fd = readFamilyData(t.id)
                const { updatedAt } = await pushTree(t.id, t.name, fd)
                setLocalCloudTs(t.id, updatedAt)
              } catch (e) { console.warn('[login sync] push local-only tree', t.id, e) }
            }
          } catch {
            /* 用户取消：保留在本地，不上传 */
          }
        }

        // B. 云端独有 → pull 到本地
        for (const ct of cloudTrees) {
          if (localIds.has(ct.id)) continue
          treeListStore.addTreeIfAbsent(ct.id, ct.name, ct.created_at, {
            dateCalendar: ct.date_calendar === 'lunar' ? 'lunar' : 'solar',
            marriagePolicy: ct.marriage_policy,
          })
          try {
            const data = await pullTree(ct.id)
            persistPulledTree(ct.id, data)
          } catch (e) { console.warn('[login sync] pull cloud-only tree', ct.id, e) }
        }

        // C. 两边都有 → 按时间戳决定方向，无 cloud_ts 或云端更新则询问
        for (const ct of cloudTrees) {
          if (!localIds.has(ct.id)) continue
          const localTs = getLocalCloudTs(ct.id)
          const treeName = treeListStore.trees.find(t => t.id === ct.id)?.name ?? ct.name

          // 时间戳已对齐：若本地日期偏好/婚姻制度与云端不同，只补推元数据（迁移后云端为列默认值）
          if (localTs && !(new Date(ct.updated_at) > new Date(localTs))) {
            const localCal = dateCalendarOf(ct.id)
            const cloudCal = ct.date_calendar === 'lunar' ? 'lunar' : 'solar'
            const localPolicy = marriagePolicyOf(ct.id)
            const cloudPolicy = normalizeMarriagePolicy(ct.marriage_policy)
            if (localCal !== cloudCal || localPolicy !== cloudPolicy) {
              try {
                const { updatedAt } = await updateTreeMeta(ct.id, {
                  name: treeName,
                  dateCalendar: localCal,
                  marriagePolicy: localPolicy,
                })
                setLocalCloudTs(ct.id, updatedAt)
              } catch (e) {
                console.warn('[login sync] align tree meta', ct.id, e)
              }
            }
            continue
          }

          if (!localTs) {
            const choice = await askSyncConflict({
              message: `「${treeName}」在本地和云端都有数据，且从未同步过，请选择保留哪份数据。`,
              pullText: '使用云端数据',
              pushText: '保留本地数据',
            })
            if (choice === 'pull') {
              const data = await pullTree(ct.id)
              persistPulledTree(ct.id, data)
              if (ct.id === treeListStore.activeTreeId) activeNeedsReload = true
            } else if (choice === 'push') {
              try {
                const fd = readFamilyData(ct.id)
                const { updatedAt } = await pushTree(ct.id, ct.name, fd)
                setLocalCloudTs(ct.id, updatedAt)
              } catch (e) { console.warn('[login sync] force push on conflict', ct.id, e) }
            }
          } else if (new Date(ct.updated_at) > new Date(localTs)) {
            const choice = await askSyncConflict({
              message: `「${treeName}」云端比本地更新。拉取将覆盖本地。`,
              pullText: '使用云端',
              pushText: '保留本地',
            })
            if (choice === 'pull') {
              try {
                const data = await pullTree(ct.id)
                persistPulledTree(ct.id, data)
                if (ct.id === treeListStore.activeTreeId) activeNeedsReload = true
              } catch (e) { console.warn('[login sync] pull updated tree', ct.id, e) }
            }
            // push/defer：保留本地，后续编辑再推
          }
        }

        if (activeNeedsReload && treeListStore.activeTreeId) {
          treeStore.loadTree(treeListStore.activeTreeId)
          onTreeChanged?.()
        }
      } catch (e) {
        console.error('[login sync]', e)
      }
    }
  )

  // ── 操作历史：记录「操作前」基线；本地保存 / 云同步仍防抖 ──
  function cloneGraphState() {
    return {
      members:       JSON.parse(JSON.stringify(treeStore.members)),
      relationships: JSON.parse(JSON.stringify(treeStore.relationships)),
      titleAliases:  { ...treeStore.titleAliases },
    }
  }

  let baseline = cloneGraphState()
  let _saveTimer = null

  watch(
    () => [treeStore.members, treeStore.relationships, treeStore.titleAliases],
    () => {
      const treeId = treeListStore.activeTreeId
      if (!treeId) return

      const desc = treeStore.consumeActionDesc()
      // 有操作描述时，立刻把「变更前」基线入栈；暂停记史（恢复/试跑）时只丢弃描述
      if (desc && !isHistoryPaused()) {
        pushSnapshot(treeId, desc, baseline)
      }
      baseline = cloneGraphState()

      clearTimeout(_saveTimer)
      _saveTimer = setTimeout(async () => {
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
