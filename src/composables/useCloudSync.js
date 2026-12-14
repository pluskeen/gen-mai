import { ElMessage, ElMessageBox } from 'element-plus'
import { watch } from 'vue'
import { normalizeMarriagePolicy } from '../config/relationTypes'
import { backupBeforeOverwrite, isHistoryPaused, localDataSummary, pushSnapshot } from '../services/historyService'
import { evaluateShrink, SHRINK_MIN_LOST, SHRINK_RATIO } from '../services/syncGuard'
import { fetchCloudTrees, getCloudCounts, getCloudUpdatedAt, getLocalCloudTs, pullTree, pushTree, setLocalCloudTs, SyncConflictError, TreePayloadInvalidError, updateTreeMeta } from '../services/syncService'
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

  /** 本次会话已确认过「缩减云端」的签名，避免自动同步反复弹窗 */
  const confirmedShrinkSigs = new Set()
  /** 破坏性收缩阈值：丢失人数下限 与 占云端比例 */
  const SHRINK_MIN_LOST = 5
  const SHRINK_RATIO    = 0.3

  function roleOf(treeId) {
    const tree = treeListStore.trees.find(t => t.id === treeId)
    return tree?.myRole || 'owner'
  }

  function isOwner(treeId) {
    return roleOf(treeId) === 'owner'
  }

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

  /**
   * 写入云端拉取结果。覆盖前自动把本地现状存入「操作历史」，
   * 所有拉取路径（手动冲突、切换族谱、登录同步、合并协作树）都会经过这里。
   */
  function persistPulledTree(treeId, data) {
    const backup = backupBeforeOverwrite(treeId, data)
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
    return backup
  }

  /**
   * 用云端列表合并本地：更新 myRole；云端有本地无则 add+pull；
   * 本地有云端无且非 owner → 视为被移除，清本地三键。
   * @returns {{ activeNeedsReload: boolean }}
   */
  async function mergeCloudTreeList(cloudTrees) {
    const cloudMap = new Map(cloudTrees.map(ct => [ct.id, ct]))
    const localSnapshot = [...treeListStore.trees]
    let activeNeedsReload = false

    // 本地有、云端无：非 owner 视为被移除
    for (const t of localSnapshot) {
      if (cloudMap.has(t.id)) continue
      const role = t.myRole || 'owner'
      if (role !== 'owner') {
        const wasActive = treeListStore.activeTreeId === t.id
        treeListStore.deleteTree(t.id)
        if (wasActive) activeNeedsReload = true
      }
    }

    // 云端有：已存在更新角色；本地无则加入并 pull
    for (const ct of cloudTrees) {
      const myRole = ct.my_role || 'owner'
      const existed = treeListStore.trees.some(t => t.id === ct.id)
      if (existed) {
        treeListStore.setTreeRole(ct.id, myRole)
      } else {
        treeListStore.addTreeIfAbsent(ct.id, ct.name, ct.created_at, {
          dateCalendar: ct.date_calendar === 'lunar' ? 'lunar' : 'solar',
          marriagePolicy: ct.marriage_policy,
          myRole,
        })
        try {
          const data = await pullTree(ct.id)
          persistPulledTree(ct.id, data)
          if (ct.id === treeListStore.activeTreeId) activeNeedsReload = true
        } catch (e) {
          console.warn('[mergeCloud] pull cloud-only tree', ct.id, e)
        }
      }
    }

    return { activeNeedsReload }
  }

  /** 接受邀请后刷新：fetch + 合并列表（供 InviteView 调用） */
  async function refreshCloudTrees() {
    if (!authStore.isLoggedIn || !authStore.userId) return
    const cloudTrees = await fetchCloudTrees(authStore.userId)
    const { activeNeedsReload } = await mergeCloudTreeList(cloudTrees)
    if (activeNeedsReload && treeListStore.activeTreeId) {
      treeStore.loadTree(treeListStore.activeTreeId)
      onTreeChanged?.()
    }
    // 若合并后有树但当前无激活，切到第一棵
    if (!treeListStore.activeTreeId && treeListStore.trees.length > 0) {
      treeListStore.switchTree(treeListStore.trees[0].id)
    }
    return cloudTrees
  }

  /**
   * 推送前的破坏性收缩检查（owner 与协作者都适用）。
   *
   * 本地数据可能是不完整的（切设备、清缓存、误操作、旧的整树覆盖残留）。
   * 而 push_tree 是「整树替换」语义：payload 里没有的成员/关系会被删除。
   * 若放任它推送，会用极少数据静默覆盖云端全量——实测中 editor 一次同步
   * 就把 39 人 39 关系覆盖成了 1 人 0 关系，owner 走强制推送也一样。
   *
   * 阈值（避免误伤正常删人）：
   *   - 本地为空、云端非空 → 一律拦（最危险场景）
   *   - 否则仅在「丢失 ≥ 5 人 且 ≥ 云端 30%」时拦
   *
   * @returns {boolean} true 表示可以继续推送
   */
  async function confirmDestructiveShrink(treeId) {
    let cloud
    try {
      cloud = await getCloudCounts(treeId)
    } catch {
      // 拉不到云端就不拦，交给 RPC 的乐观锁兜底
      return true
    }
    const local = {
      members:       treeStore.members.length,
      relationships: treeStore.relationships.length,
    }
    const verdict = evaluateShrink(cloud, local, { minLost: SHRINK_MIN_LOST, ratio: SHRINK_RATIO })
    if (!verdict.block) return true

    const { lostMembers, lostRelationships } = verdict
    // 同一规模变更同会话内只确认一次，避免自动同步反复弹窗
    const sig = `${treeId}|${cloud.members}|${local.members}`
    if (confirmedShrinkSigs.has(sig)) return true

    // 文案原则：一句话说清「会删什么」，一句话给出「怎么办」。
    // 不解释原理、不重复按钮含义——用户此刻只需要做决定。
    const lost = `将删除云端 ${lostMembers} 人${lostRelationships ? `、${lostRelationships} 条关系` : ''}`
    const advice = verdict.reason === 'empty-local'
      ? '本机暂无成员，很可能是数据没加载出来。'
      : '若本机数据不完整，请先「拉取云端」。'

    try {
      await ElMessageBox.confirm(
        `云端 ${cloud.members} 人，本机 ${local.members} 人。\n${lost}。\n\n${advice}`,
        '这次同步会删除云端数据',
        {
          confirmButtonText: '确认删除并同步',
          cancelButtonText: '先不删',
          type: 'warning',
          confirmButtonClass: 'el-button--danger',
        }
      )
      confirmedShrinkSigs.add(sig)
      return true
    } catch {
      ElMessage.info('已取消，云端数据未改动')
      return false
    }
  }

  /**
   * 受保护的整树推送：所有 pushTree 调用统一走这里，先做破坏性收缩检查。
   * push_tree 是整树替换语义，任何直调都可能把云端清空，因此不放开旁路。
   *
   * 统一在这里维护 authStore 的同步状态：登录同步、切换族谱「保留本机」、
   * 「本地独有」上传等都直接调用本函数而不过 syncToCloud，若状态只写在
   * syncToCloud 里，这些路径推送成功后左上角仍会停在「未同步」。
   *
   * @returns {{ updatedAt: string } | null} 用户取消破坏性推送时返回 null
   */
  async function pushGuarded(treeId, treeName, familyData, expectedTs) {
    if (!authStore.isLoggedIn) return null
    if (!(await confirmDestructiveShrink(treeId))) {
      authStore.setSyncConflict()
      return null
    }
    authStore.setSyncing()
    try {
      const res = await pushTree(treeId, treeName, familyData, expectedTs)
      setLocalCloudTs(treeId, res.updatedAt)
      authStore.setSyncSuccess()
      return res
    } catch (e) {
      if (e instanceof SyncConflictError) {
        authStore.setSyncConflict()
        ElMessage.warning('云端已有更新，请点同步按钮选择「拉取云端」')
      } else if (e instanceof TreePayloadInvalidError) {
        authStore.setSyncError(e.summary)
        ElMessage.error(`同步被拒绝：${e.summary}`)
      } else {
        authStore.setSyncError(e.message ?? '同步失败')
        ElMessage.error(`同步失败：${e.message ?? '未知错误'}`)
        console.error('[Sync]', e)
      }
      throw e
    }
  }

  // ── 云同步核心函数 ─────────────────────────────────────────
  async function syncToCloud(treeId, force = false) {
    if (!authStore.isLoggedIn || !treeId) return
    const tree = treeListStore.trees.find(t => t.id === treeId)
    if (!tree) return
    const localTs = getLocalCloudTs(treeId)
    // 非 owner 时 force 无效：始终传 localTs，不可 null（RPC 对非 owner 的 null 会 GM409）
    const expectedTs = isOwner(treeId) && force ? null : localTs
    try {
      // 非强制模式下把本地记录的时间戳作为乐观锁基准传给 pushTree，
      // 由数据库层的条件更新原子判定"检测"与"写入"之间是否被其他设备抢先推送，
      // 避免应用层"先查时间戳再异步推送"两步之间的竞态窗口。
      // 同步状态、本地时间戳、失败提示统一由 pushGuarded 维护。
      await pushGuarded(treeId, tree.name, {
        members:       treeStore.members,
        relationships: treeStore.relationships,
        titleAliases:  treeStore.titleAliases,
        dateCalendar:  dateCalendarOf(treeId),
        marriagePolicy: marriagePolicyOf(treeId),
      }, expectedTs)
    } catch {
      /* pushGuarded 已写好 authStore 状态并提示，这里只吞掉异常避免调用方崩溃 */
    }
  }

  async function applyCloudData(treeId, data, { toast = true } = {}) {
    // persistPulledTree 内部已完成「覆盖前备份到操作历史」
    const backup = persistPulledTree(treeId, data)
    if (treeId === treeListStore.activeTreeId) {
      treeStore.loadTree(treeId)
      onTreeChanged?.()
    }
    if (toast) {
      if (backup?.backedUp) {
        ElMessage.success(`已拉取云端数据；本机原 ${backup.members} 人已存入「操作历史」`)
      } else {
        ElMessage.success('已拉取云端数据')
      }
    }
  }

  async function handlePullFromCloud(treeId) {
    try {
      const data = await pullTree(treeId)
      await applyCloudData(treeId, data)
    } catch (e) {
      ElMessage.error('拉取失败：' + (e.message ?? ''))
    }
  }

  /**
   * 冲突提示文案。
   * 原则：先说「发生了什么」，再说「点哪个会怎样」，最后给「可恢复」的定心丸。
   * 非 owner 没有强制推送通道，必须让用户看清损失再确认。
   */
  function conflictMessage(treeId, { owner, base }) {
    if (owner) return `${base}\n\n拉取会用云端覆盖本机；覆盖前自动存一份到「操作历史」，可恢复。`
    const s = localDataSummary(treeId)
    const local = s.members > 0
      ? `本机 ${s.members} 人 / ${s.relationships} 条关系`
      : '本机暂无数据'
    return `${base}\n\n${local}。拉取会用云端覆盖本机；覆盖前自动存一份到「操作历史」，可恢复。`
  }

  async function handleManualSync() {
    const treeId = treeListStore.activeTreeId
    if (!treeId) return
    const owner = isOwner(treeId)
    treeStore.saveTree(treeId)
    // 冲突检测
    try {
      const cloudTs = await getCloudUpdatedAt(treeId)
      const localTs = getLocalCloudTs(treeId)
      if (cloudTs && localTs && new Date(cloudTs) > new Date(localTs)) {
        const choice = await askSyncConflict({
          message: conflictMessage(treeId, {
            owner,
            base: owner
              ? '云端有更新的版本。'
              : '其他协作者已更新云端。',
          }),
          pullText: '拉取云端',
          pushText: owner ? '用本机覆盖' : undefined,
          allowPush: owner,
        })
        if (choice === 'pull') {
          await handlePullFromCloud(treeId)
        } else if (choice === 'push' && owner) {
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
    await syncToCloud(treeId, owner)
    if (authStore.syncStatus === 'success') ElMessage.success('已同步到云端')
    else if (authStore.syncStatus === 'error') ElMessage.error('同步失败：' + authStore.syncError)
    else if (authStore.syncStatus === 'conflict') {
      const choice = await askSyncConflict({
        message: conflictMessage(treeId, {
          owner,
          base: owner
            ? '云端又有更新，本次推送未生效。'
            : '其他协作者刚更新了云端，本次推送未生效。',
        }),
        pullText: '拉取云端',
        pushText: owner ? '用本机覆盖' : undefined,
        allowPush: owner,
      })
      if (choice === 'pull') await handlePullFromCloud(treeId)
      else if (choice === 'push' && owner) {
        await syncToCloud(treeId, true)
        if (authStore.syncStatus === 'success') ElMessage.success('已用本机覆盖云端')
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
        const owner = isOwner(newId)
        const switchBase = localTs
          ? `「${treeName}」云端有更新。`
          : `「${treeName}」云端已有数据，本机还没同步过。`
        const choice = await askSyncConflict({
          message: conflictMessage(newId, { owner, base: switchBase }),
          pullText: '拉取云端',
          pushText: owner ? '保留本机' : undefined,
          allowPush: owner,
        })
        if (choice === 'pull') {
          const data = await pullTree(newId)
          await applyCloudData(newId, data)
        } else if (choice === 'push' && owner && !localTs) {
          // 从未同步：保留本地 → 推到云端（仅 owner）
          const fd = readFamilyData(newId)
          const res = await pushGuarded(newId, treeName, fd, null)
          if (res) ElMessage.success('已保留本机并上传')
        } else if (choice === 'push' && owner) {
          ElMessage.info('已保留本机数据，编辑后会尝试同步')
        }
        // defer / 非 owner：稍后，保持本地视图
      } catch (e) {
        console.warn('[pullTree on switch]', e)
      }
    }
  )

  // ── 登录后完整同步策略（顺序硬要求：先合并 myRole，再判本地独有）──
  // immediate：App.vue 已先 init 时，进 /app 时 isLoggedIn 已为 true，必须立刻跑一遍
  watch(
    () => authStore.isLoggedIn,
    async (loggedIn) => {
      if (!loggedIn) return
      try {
        // 1. 拉取云端列表（含协作树）
        const cloudTrees = await fetchCloudTrees(authStore.userId)
        const cloudMap = new Map(cloudTrees.map(ct => [ct.id, ct]))

        // 2. 先合并 myRole / 云端独有 pull / 被移除清本地
        const { activeNeedsReload: removedReload } = await mergeCloudTreeList(cloudTrees)
        let activeNeedsReload = removedReload

        // 3. 本地独有 → 仅 owner（或缺省）可询问上传；协作树永不进此分支
        //    自动创建的空「默认家谱」不算待上传：既不该提示，也不该往云端推空树。
        const localOnly = []
        const emptyLocalOnly = []
        for (const t of treeListStore.trees) {
          if (cloudMap.has(t.id)) continue
          if ((t.myRole || 'owner') !== 'owner') continue
          const summary = localDataSummary(t.id)
          if (summary.members > 0 || summary.relationships > 0) {
            localOnly.push({ tree: t, summary })
          } else {
            emptyLocalOnly.push(t)
          }
        }
        if (localOnly.length > 0) {
          // 逐棵标出人数，避免用户以为每棵都重要（例如只剩一棵测试用的 1 人家谱）
          const detail = localOnly
            .map(({ tree, summary }) =>
              `「${tree.name}」${summary.members} 人${summary.relationships ? `、${summary.relationships} 条关系` : ''}`
            )
            .join('\n')
          try {
            await ElMessageBox.confirm(
              `以下族谱只在本机存在，云端还没有：\n\n${detail}\n\n是否上传到当前账号？`,
              '上传本地族谱',
              {
                confirmButtonText: '上传到云端',
                cancelButtonText: '暂不上传',
                type: 'info',
              }
            )
            for (const { tree: t } of localOnly) {
              try {
                const fd = readFamilyData(t.id)
                await pushGuarded(t.id, t.name, fd, null)
              } catch (e) { console.warn('[login sync] push local-only tree', t.id, e) }
            }
          } catch {
            /* 用户取消：保留在本地，不上传 */
          }
        }
        if (emptyLocalOnly.length > 0) {
          // 空族谱没有上传价值，静默留在本地即可（不需要打扰用户）
          console.debug('[login sync] skip empty local-only trees', emptyLocalOnly.map(t => t.id))
        }

        // 4. 两边都有 → 按时间戳决定方向；非 owner 不允许 push / 强制保留本地
        for (const ct of cloudTrees) {
          if (!treeListStore.trees.some(t => t.id === ct.id)) continue
          const localTs = getLocalCloudTs(ct.id)
          const treeName = treeListStore.trees.find(t => t.id === ct.id)?.name ?? ct.name
          const owner = (ct.my_role || 'owner') === 'owner'

          // 时间戳已对齐：若本地日期偏好/婚姻制度与云端不同，只补推元数据（仅 owner）
          if (localTs && !(new Date(ct.updated_at) > new Date(localTs))) {
            if (!owner) continue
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
                }, { myRole: 'owner' })
                setLocalCloudTs(ct.id, updatedAt)
              } catch (e) {
                console.warn('[login sync] align tree meta', ct.id, e)
              }
            }
            continue
          }

          if (!localTs) {
            const choice = await askSyncConflict({
              message: conflictMessage(ct.id, {
                owner,
                base: `「${treeName}」本机和云端都有数据，且从未同步过。`,
              }),
              pullText: '用云端',
              pushText: owner ? '用本机' : undefined,
              allowPush: owner,
            })
            if (choice === 'pull') {
              const data = await pullTree(ct.id)
              persistPulledTree(ct.id, data)
              if (ct.id === treeListStore.activeTreeId) activeNeedsReload = true
            } else if (choice === 'push' && owner) {
              try {
                const fd = readFamilyData(ct.id)
                await pushGuarded(ct.id, ct.name, fd, null)
              } catch (e) { console.warn('[login sync] force push on conflict', ct.id, e) }
            }
          } else if (new Date(ct.updated_at) > new Date(localTs)) {
            const choice = await askSyncConflict({
              message: conflictMessage(ct.id, {
                owner,
                base: `「${treeName}」云端比本机新。`,
              }),
              pullText: '用云端',
              pushText: owner ? '用本机' : undefined,
              allowPush: owner,
            })
            if (choice === 'pull') {
              try {
                const data = await pullTree(ct.id)
                persistPulledTree(ct.id, data)
                if (ct.id === treeListStore.activeTreeId) activeNeedsReload = true
              } catch (e) { console.warn('[login sync] pull updated tree', ct.id, e) }
            }
            // push/defer：保留本地，后续编辑再推（非 owner 不会走到 push）
          }
        }

        if (activeNeedsReload && treeListStore.activeTreeId) {
          treeStore.loadTree(treeListStore.activeTreeId)
          onTreeChanged?.()
        }
      } catch (e) {
        console.error('[login sync]', e)
      }
    },
    { immediate: true },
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
    refreshCloudTrees,
  }
}
