import { ElMessage, ElMessageBox } from 'element-plus'
import { getCurrentScope, nextTick, onScopeDispose, watch } from 'vue'
import { normalizeMarriagePolicy } from '../config/relationTypes'
import { isCloudUpdatedAtNewer } from '../utils/cloudTimestamp'
import { isHistoryPaused, localDataSummary, pushSnapshot } from '../services/historyService'
import { evaluateShrink, SHRINK_MIN_LOST, SHRINK_RATIO } from '../services/syncGuard'
import {
  fetchCloudTrees,
  getCloudCounts,
  getCloudUpdatedAt,
  getLocalCloudTs,
  pullTree,
  pushTree,
  setLocalCloudHash,
  setLocalCloudTs,
  SyncConflictError,
  updateTreeMeta,
} from '../services/syncService'
import { getSubmittedBase, saveSubmittedBase } from '../services/changeBase'
import {
  clearLocalCloudDirty,
  isLocalCloudDirty,
  markLocalCloudDirty,
} from '../services/cloudDirty'
import { diffGraphs } from '../services/changeDiff'
import {
  listTreesWithLocalResolved,
  localResolvePayload,
  settleLocalResolved,
} from '../services/localReviewDecisions'
import { consumePreviewSyncSuppression } from '../services/previewSyncSuppression'
import { useAuthStore } from '../stores/authStore'
import { useChangeReviewStore } from '../stores/changeReviewStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useTreeStore } from '../stores/treeStore'
import { askSyncConflict } from './askSyncConflict'

/**
 * 多族谱云同步编排。
 *
 * 角色分工（正式树只能由 owner 同步上云）：
 *   owner  —— 拉取 / 推送 / 元数据对齐；编辑后防抖自动 push
 *   editor —— 只有拉取；改动进「变更包」，由 owner 审合。
 *             编辑后不推送（服务端 42501 会拒绝），由 ChangeStatusBar 提示提交。
 *
 * 底层网络/映射逻辑在 services/syncService.js，这里只负责「什么时候调用」。
 * onTreeChanged：族谱数据被（重新）加载到内存后调用一次，供调用方触发 fitView 等视图效果。
 */
export function useCloudSync({ onTreeChanged } = {}) {
  const treeStore = useTreeStore()
  const treeListStore = useTreeListStore()
  const authStore = useAuthStore()
  const changeReviewStore = useChangeReviewStore()

  /** 本次会话已确认过「缩减云端」的签名，避免自动同步反复弹窗 */
  const confirmedShrinkSigs = new Set()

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

  /**
   * 把画布内存落盘到 treeId —— 仅当内存里装的正是这棵树。
   *
   * `treeStore.saveTree` 不看 loadedTreeId，直接写当前 members；
   * 内存还停在别的树时调用它，等于把 A 树的内容覆盖进 B 树（§4.7）。
   */
  function saveLoadedTree(treeId) {
    if (!treeId || treeStore.loadedTreeId !== treeId) return false
    treeStore.saveTree(treeId)
    return true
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
   * 写入云端拉取结果。
   *
   * 不再在覆盖前备份到「操作历史」：owner 的拉取由破坏性收缩拦截把关。
   * 协作者有未交改动时不得走这条覆盖路径（§6.5），须先合并。
   * 操作历史只服务于用户自己的本地撤销。
   */
  function persistPulledTree(treeId, data) {
    // 拉取返回时树可能已被退出登录清掉，不能把刚删的本地键写回去
    if (!treeListStore.trees.some(t => t.id === treeId)) return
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
    if (data.contentHash) setLocalCloudHash(treeId, data.contentHash)
    clearLocalCloudDirty(treeId)
    // 整树被云端覆盖：本机「已接受、待同步」的内容随之消失，两份清单必须一起作废。
    // 否则下一次同步会把这些包标成 accepted，而正式版里根本没有它们的内容
    // （破坏「accepted ⟺ 内容已在正式版里」）。包在云端仍是 pending，下次登录重新处理。
    // 清盘 + 通知抽屉重读（ref 副本要跟着重读）都收在 dropLocalDecisions 里。
    changeReviewStore.dropLocalDecisions(treeId)
  }

  /** 协作者工作副本相对已提交基线是否还有未交改动 */
  function editorHasUnsubmitted(treeId) {
    const base = getSubmittedBase(treeId)
    if (!base) return false
    const useMemory = treeStore.loadedTreeId === treeId
    const graph = useMemory
      ? {
          members: treeStore.members,
          relationships: treeStore.relationships,
          titleAliases: treeStore.titleAliases,
        }
      : readFamilyData(treeId)
    return diffGraphs(base, graph).length > 0
  }

  /** 拉取正式版后把协作者基线换成云端快照，并通知状态条重算 */
  function adoptEditorCloudBase(treeId, data) {
    saveSubmittedBase(treeId, {
      cloudUpdatedAt: data.updatedAt,
      cloudHash: data.contentHash ?? null,
      members: data.members ?? [],
      relationships: data.relationships ?? [],
      titleAliases: data.titleAliases && typeof data.titleAliases === 'object' ? data.titleAliases : {},
    })
    changeReviewStore.noteCloudAligned()
  }

  /**
   * 协作者对齐云端：有未交改动则拒绝覆盖，交给状态条合并。
   * @returns {Promise<boolean>} 是否已用云端覆盖本机
   */
  async function pullEditorCloud(treeId, data = null) {
    if (editorHasUnsubmitted(treeId)) {
      ElMessage.warning('有未交改动，请点顶部状态条先合并')
      return false
    }
    const cloud = data ?? await pullTree(treeId)
    await applyCloudData(treeId, cloud)
    adoptEditorCloudBase(treeId, cloud)
    return true
  }

  /**
   * 用云端列表合并本地：更新 myRole；云端有本地无则 add+pull；
   * 本地有云端无且非 owner → 视为被移除，清本地数据键。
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
      // 云端存在的树一定归属某账号：owner 时归当前账号，协作树归云端 owner。
      // 列名是 `trees.user_id`（fetchCloudTrees 的 listCols 里没有 owner_user_id），
      // 写成 owner_user_id 会拿到 undefined → 协作树被当成本机草稿。
      const ownerUserId = myRole === 'owner' ? authStore.userId : (ct.user_id ?? null)
      const existed = treeListStore.trees.some(t => t.id === ct.id)
      if (existed) {
        treeListStore.setTreeRole(ct.id, myRole)
      } else {
        treeListStore.addTreeIfAbsent(ct.id, ct.name, ct.created_at, {
          dateCalendar: ct.date_calendar === 'lunar' ? 'lunar' : 'solar',
          marriagePolicy: ct.marriage_policy,
          myRole,
          ownerUserId,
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

    // 合并后有树但当前没有激活项（清过本地数据 / 换设备 / 被移除后仅剩协作树），
    // 切到第一棵，否则界面会停在空状态，明明云端有树却看不到。
    if (!treeListStore.activeTreeId && treeListStore.trees.length > 0) {
      treeListStore.switchTree(treeListStore.trees[0].id)
      activeNeedsReload = true
    }

    return { activeNeedsReload }
  }

  /**
   * 推送前的破坏性收缩检查（仅 owner 可达）。
   *
   * 本地数据可能是不完整的（切设备、清缓存、误操作）。
   * 而 push_tree 是「整树替换」语义：payload 里没有的成员/关系会被删除。
   * 若放任它推送，会用极少数据静默覆盖云端全量——实测中一次同步
   * 就把 39 人 39 关系覆盖成了 1 人 0 关系。
   *
   * 阈值（避免误伤正常删人）：
   *   - 本地为空、云端非空 → 一律拦（最危险场景）
   *   - 否则仅在「丢失 ≥ 5 人 且 ≥ 云端 30%」时拦
   *
   * 本地人数必须取**即将推送的 payload**，不能读当前打开的 treeStore：
   * 登录补传 / 切树保留本机时，推的可能不是屏幕上那棵树。
   *
   * @param {string} treeId
   * @param {{ members?: any[], relationships?: any[] }} familyData 本次 push 的整树
   * @returns {boolean} true 表示可以继续推送
   */
  async function confirmDestructiveShrink(treeId, familyData) {
    let cloud
    try {
      cloud = await getCloudCounts(treeId)
    } catch {
      // 拉不到云端就不拦，交给 RPC 的乐观锁兜底
      return true
    }
    const local = {
      members:       Array.isArray(familyData?.members) ? familyData.members.length : 0,
      relationships: Array.isArray(familyData?.relationships) ? familyData.relationships.length : 0,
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
      ? '本地暂无成员，很可能是数据没加载出来。'
      : '若本地数据不完整，请先「拉取云端」。'

    try {
      await ElMessageBox.confirm(
        `云端 ${cloud.members} 人，本地 ${local.members} 人。\n${lost}。\n\n${advice}`,
        '这次同步会删除云端数据',
        {
          confirmButtonText: '确认删除并同步',
          cancelButtonText: '先不删',
          type: 'warning',
          confirmButtonClass: 'el-button--danger',
        },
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
   * 只有 owner 能同步正式树：editor 走变更包，不经过这里。
   *
   * 没有闸门：树上残留 pending 包不影响本次推进正式版，它们会原样留在
   * 云端，下次登录照常出现在审合抽屉里。本次要结案的包通过 options 里的
   * 两份 id 清单在同一事务里落库。
   *
   * @param {{ resolvingSubmissionIds?: string[]|null, rejectingSubmissions?: Array<{id: string, note?: string|null}>|null }} [options]
   * @returns {{ updatedAt: string } | null} 用户取消破坏性推送时返回 null
   */
  async function pushGuarded(treeId, treeName, familyData, expectedTs, options = {}) {
    if (!authStore.isLoggedIn) return null

    const tree = treeListStore.trees.find(t => t.id === treeId)
    // 正式树只有 owner 能写：editor 的改动走「提交变更包」，
    // 一旦这里放过，就是一记必然被服务端 42501 拒绝的请求。
    if (tree && (tree.myRole || 'owner') !== 'owner') {
      console.warn('[sync] refuse to push collaborative tree', treeId)
      return null
    }
    // 只允许推送「归属当前账号」的树。两种必须拦住的情况：
    //   - ownerUserId === null  → 草稿，用户选择过「不加入账号」
    //   - ownerUserId !== 当前账号 → 其他账号的本地残留（换账号 / 未清理干净）
    // 因为 `push_tree` 对云端不存在的 id 走「首次创建 → 调用者成为 owner」，
    // 一旦漏拦就会把别人的树静默推成自己的（实测：刷新时数据变化触发的
    // 防抖同步，抢在登录同步的网络请求之前跑，就能把其他账号的树推上去）。
    if (tree && tree.ownerUserId && tree.ownerUserId !== authStore.userId) {
      console.warn('[sync] refuse to push tree owned by another account', treeId)
      return null
    }
    if (tree && treeListStore.isDraft(tree)) {
      console.warn('[sync] refuse to push draft tree', treeId)
      return null
    }
    if (!(await confirmDestructiveShrink(treeId, familyData))) {
      authStore.setSyncConflict()
      return null
    }
    authStore.setSyncing()
    try {
      const wasUnuploaded = !getLocalCloudTs(treeId)
      // 任何一次推送都带上本机已处理的包：内容与包状态的收敛必须同事务，
      // 否则一次自动防抖推送就可能让「正式版已含这包内容、包却还是 pending」，
      // 协作者那边就永远处在不一致里。显式传了就以显式清单为准。
      const local = localResolvePayload(treeId)
      const sent = {
        resolvingSubmissionIds: options.resolvingSubmissionIds ?? local.resolvingSubmissionIds,
        rejectingSubmissions:   options.rejectingSubmissions ?? local.rejectingSubmissions,
      }
      const res = await pushTree(treeId, treeName, familyData, expectedTs, sent)
      if (!treeListStore.trees.some(t => t.id === treeId)) return res
      setLocalCloudTs(treeId, res.updatedAt)
      clearLocalCloudDirty(treeId)
      // 已在服务端结案：只清掉这次真的传上去的那些 id。
      // 显式清单（抽屉的「同步」）可能只覆盖本机一部分决定，整份清空会让
      // 其余包永远停在服务端 pending 而在本机消失（内容已随本次整树推送进正式版）。
      settleLocalResolved(treeId, sent)
      authStore.setSyncSuccess()
      // 新建树首次上云后，状态条才能真正 list；未上云期间的空结果不够
      if (wasUnuploaded) changeReviewStore.noteCloudAligned()
      return res
    } catch (e) {
      // 判据优先用 code：instanceof 在模块被替换 / 跨包时不可靠
      if (e instanceof SyncConflictError || e?.code === 'SYNC_CONFLICT') {
        authStore.setSyncConflict()
        ElMessage.warning('云端已有更新，请点同步按钮选择「拉取云端」')
      } else if (e?.code === 'RESOLVE_MISMATCH') {
        // 本机清单里的包已被别处处理（例如另一台设备先同步了）：整笔回滚，云端未变
        authStore.setSyncError(e.message)
        ElMessage.warning(e.message)
      } else if (e?.code === 'TREE_PAYLOAD_INVALID') {
        authStore.setSyncError(e.summary ?? e.message)
        ElMessage.error(`同步被拒绝：${e.summary ?? e.message}`)
      } else if (e?.code === 'TREE_NAME_TAKEN') {
        // 数据库 trees_user_name_unique 拦截：本地改本地列表不会生效，必须换名
        authStore.setSyncError(e.message)
        ElMessage.error(e.message)
      } else {
        authStore.setSyncError(e.message ?? '同步失败')
        ElMessage.error(`同步失败：${e.message ?? '未知错误'}`)
        console.error('[Sync]', e)
      }
      throw e
    }
  }

  // ── 云同步核心函数 ─────────────────────────────────────────

  /**
   * 把本机正式树同步到云端（仅 owner，防抖自动推送专用）。
   *
   * 只推当前激活树：画布内存只装得下它（§4.7），且 editor 没有同步通道。
   * 没有闸门：树上还有 pending 包也照常推进正式版；本机已处理的包由
   * pushGuarded 自动带上两份清单，在同一事务里结案。
   * 强制覆盖云端（丢弃乐观锁基准）走 pushGuarded 的显式调用，不在这里。
   */
  async function syncToCloud(treeId) {
    if (!authStore.isLoggedIn || !treeId) return
    if (treeId !== treeListStore.activeTreeId || treeStore.loadedTreeId !== treeId) return
    const tree = treeListStore.trees.find(t => t.id === treeId)
    if (!tree) return
    // 草稿从未归属账号，防抖同步不应触发；pushGuarded 仍保留兜底拦截
    if (treeListStore.isDraft(tree)) return
    // editor 没有同步通道：改动必须走变更包，这里直接返回
    if (!isOwner(treeId)) return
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
      }, getLocalCloudTs(treeId))
    } catch {
      /* pushGuarded 已写好 authStore 状态并提示，这里只吞掉异常避免调用方崩溃 */
    }
  }

  async function applyCloudData(treeId, data, { toast = true } = {}) {
    persistPulledTree(treeId, data)
    if (treeId === treeListStore.activeTreeId) {
      treeStore.loadTree(treeId)
      onTreeChanged?.()
    }
    if (toast) ElMessage.success('已拉取云端数据')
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
   * editor 没有同步通道，只提供「用云端」；他的改动走变更包提交。
   */
  function conflictMessage(treeId, { owner, base }) {
    if (owner) return `${base}\n\n拉取会用云端覆盖本地。`
    const s = localDataSummary(treeId)
    const local = s.members > 0
      ? `本地 ${s.members} 人 / ${s.relationships} 条关系`
      : '本地暂无数据'
    return `${base}\n\n${local}。拉取会用云端覆盖本地。`
  }

  /**
   * 左上角「同步」：把**本机所有**「我的族谱」一次同步到云端（不止当前激活树）。
   *
   * 同步 = 推正式树 + 把本机已接受 / 已拒绝的提交一并结案（同一事务）。
   * 因此这里先算一遍「哪些树还有本机已处理、尚未同步的内容」，弹框说明现状，
   * 用户可以选择：继续（连同这些处理一起上云）／先去某棵树的抽屉里处理／取消。
   *
   * 说明文案必须能离线算出：本机清单是唯一的判据，不查网络。
   */
  async function handleManualSync() {
    const treeId = treeListStore.activeTreeId
    if (!treeId) return
    const owner = isOwner(treeId)

    // editor：同步 = 对齐云端正式版。有未交改动时不得覆盖，须走状态条合并。
    if (!owner) {
      try {
        const cloudTs = await getCloudUpdatedAt(treeId)
        const localTs = getLocalCloudTs(treeId)
        if (cloudTs && localTs && cloudTs === localTs) {
          ElMessage.info('已是最新版本')
          return
        }
        if (editorHasUnsubmitted(treeId)) {
          ElMessage.warning('有未交改动，请点顶部状态条先合并')
          return
        }
        const choice = await chooseEditorPull(treeId, cloudTs, localTs)
        if (choice === 'pull') await pullEditorCloud(treeId)
      } catch (e) {
        ElMessage.error('拉取失败：' + (e?.message ?? ''))
      }
      return
    }

    // 本机已处理、尚未同步的提交：先说明，再决定是否一起上云
    const pendingLocal = listTreesWithLocalResolved(
      treeListStore.trees.filter(t =>
        (t.myRole || 'owner') === 'owner' &&
        t.ownerUserId === authStore.userId &&
        !treeListStore.isDraft(t),
      ),
    )
    if (pendingLocal.length > 0) {
      const choice = await confirmSyncWithLocalResolved(pendingLocal)
      if (choice === 'drawer') {
        // 去对应族谱的「变更合并」抽屉里单独同步。
        //
        // 必须**同时切换激活树**：merge / 同步读写的是画布内存（treeStore），
        // 它只装得下一棵树。抽屉看别的树而内存还是当前树时，接受会把内容写进
        // 错误的树，同步更会把当前树的内容推到另一棵树名下（整树替换）。
        const target = pendingLocal[0].id
        if (target !== treeId) {
          treeListStore.switchTree(target)
          await nextTick()
        }
        changeReviewStore.open(target)
        return
      }
      if (choice !== 'sync') return
    }

    // 当前这棵树：云端更新时先问方向（用云端还是用本机覆盖）
    saveLoadedTree(treeId)
    try {
      const cloudTs = await getCloudUpdatedAt(treeId)
      const localTs = getLocalCloudTs(treeId)
      // 微秒精度：Date 会截到毫秒，同一毫秒内的云端推进会被当成没更新
      if (cloudTs && localTs && isCloudUpdatedAtNewer(cloudTs, localTs)) {
        const choice = await askSyncConflict({
          message: conflictMessage(treeId, { owner, base: '云端有更新的版本。' }),
          pullText: '拉取云端',
          pushText: '用本地覆盖',
        })
        if (choice === 'pull') {
          await handlePullFromCloud(treeId)
          return
        }
        if (choice === 'push') {
          await syncOwnTrees({ activeTreeId: treeId, forceTsFor: { id: treeId, ts: null } })
          if (authStore.syncStatus === 'success') ElMessage.success('已强制推送到云端')
          else if (authStore.syncStatus === 'error') ElMessage.warning(authStore.syncError ?? '同步失败')
          return
        }
        authStore.setSyncConflict()
        ElMessage.info('已取消，可稍后点同步处理')
        return
      }
    } catch { /* 网络问题，直接同步 */ }

    const { uploaded, failed } = await syncOwnTrees({ activeTreeId: treeId })

    if (failed.length === 0) {
      ElMessage.success(`已同步 ${uploaded} 个族谱到云端`)
      return
    }
    if (uploaded > 0) {
      ElMessage.warning(`${uploaded} 个族谱已同步，「${failed[0].name}」等 ${failed.length} 个未成功`)
    } else {
      ElMessage.error(`同步失败：${failed[0].error?.message ?? '未知错误'}`)
    }
  }

  /**
   * 提示：本机已有处理结果、尚未同步。
   *
   * 文案只说三件事：哪些树有、点继续会怎样、不想同步怎么办。
   * 「继续同步」= 连同本机决定一起上云；
   * 「去抽屉单独同步」= **切到那棵树**再打开抽屉（画布内存只装得下激活树，
   * 不切过去的话，抽屉里的接受 / 同步会把当前树的内容写到那棵树上）；
   * 关掉弹窗 = 什么都不做（本机处理仍在，下次还能同步）。
   *
   * @returns {Promise<'sync' | 'drawer' | 'cancel'>}
   */
  async function confirmSyncWithLocalResolved(pendingLocal) {
    const lines = pendingLocal
      .map(t => {
        const parts = []
        if (t.accepted) parts.push(`${t.accepted} 个已接受`)
        if (t.rejected) parts.push(`${t.rejected} 个已拒绝`)
        return `「${t.name}」${t.accepted + t.rejected} 个提交（${parts.join('、')}）`
      })
      .join('\n')
    const total = pendingLocal.reduce((sum, t) => sum + t.count, 0)
    const first = pendingLocal[0]
    const onlyOne = pendingLocal.length === 1
    try {
      await ElMessageBox.confirm(
        `以下族谱有已在本机处理、但还没同步的提交：\n\n${lines}\n\n` +
        `「继续同步」会把这 ${total} 个提交的决定和所有族谱内容一起写入云端：\n` +
        `接受的内容成为正式版，拒绝的在提交者那里显示为「已拒绝」。\n\n` +
        (onlyOne
          ? `只想先同步这一个族谱，可以到它的「变更合并」抽屉里单独同步。`
          : `只想先同步某一个族谱，可以到它的「变更合并」抽屉里单独同步。`),
        '有尚未同步的提交',
        {
          confirmButtonText: '继续同步',
          cancelButtonText: onlyOne ? '去抽屉单独同步' : `去「${first.name}」抽屉同步`,
          distinguishCancelAndClose: true,
          type: 'warning',
        },
      )
      return 'sync'
    } catch (action) {
      return action === 'cancel' ? 'drawer' : 'cancel'
    }
  }

  /**
   * 同步所有「我的族谱」。
   *
   * 逐棵推送，单棵失败不影响其余；全部结束后汇总一句结果。
   * 没有闸门：某棵树还有没处理完的提交也照常推送正式版，
   * 那些包留在云端 pending，下次登录仍会在抽屉里。
   *
   * @param {{ activeTreeId?: string, forceTsFor?: { id: string, ts: string|null }|null }} [options]
   *   forceTsFor：这棵树的乐观锁基准强制改用 ts（null = 覆盖云端，丢弃基准）
   * @returns {Promise<{ uploaded: number, failed: Array<{ id: string, name: string, error: any }> }>}
   */
  async function syncOwnTrees({ activeTreeId = null, forceTsFor = null } = {}) {
    const own = treeListStore.trees.filter(t =>
      (t.myRole || 'owner') === 'owner' &&
      t.ownerUserId === authStore.userId &&
      !treeListStore.isDraft(t),
    )
    // 激活树必须先落盘：内存里的最新改动还没写进 localStorage
    saveLoadedTree(activeTreeId)

    let uploaded = 0
    const failed = []
    for (const t of own) {
      try {
        const fd = readFamilyData(t.id)
        const expectedTs = forceTsFor?.id === t.id ? forceTsFor.ts : getLocalCloudTs(t.id)
        const res = await pushGuarded(t.id, t.name, fd, expectedTs)
        if (res?.updatedAt) uploaded += 1
        else if (authStore.syncStatus === 'error') {
          failed.push({ id: t.id, name: t.name, error: new Error(authStore.syncError ?? '同步失败') })
        }
      } catch (e) {
        console.warn('[sync all] push tree', t.id, e)
        failed.push({ id: t.id, name: t.name, error: e })
      }
    }
    return { uploaded, failed }
  }

  /** editor 的拉取确认：只有「用云端 / 稍后」两个出口 */
  async function chooseEditorPull(treeId, cloudTs, localTs) {
    const treeName = treeListStore.trees.find(t => t.id === treeId)?.name ?? '当前族谱'
    const base = !localTs
      ? `「${treeName}」云端已有数据，本地还没同步过。`
      : '其他协作者或维护人已更新云端。'
    try {
      await ElMessageBox.confirm(
        conflictMessage(treeId, { owner: false, base }),
        '拉取云端最新版本',
        {
          confirmButtonText: '拉取云端',
          showCancelButton: false,
          distinguishCancelAndClose: true,
          type: 'warning',
          closeOnClickModal: false,
        },
      )
      return 'pull'
    } catch {
      return 'defer'
    }
  }

  // ── 切换族谱 ──────────────────────────────────────────────
  //
  // 拆成两个 watcher，关键是「加载」必须同步执行：
  //
  //   1. flush:'sync' —— 只管本地加载。switchTree() 一返回，内存里就已经是新树。
  //      早先放在默认（异步）watcher 里，与随后的用户编辑竞争：watcher 晚一拍执行
  //      loadTree，会把刚加进内存的成员用 localStorage 的旧数据覆盖掉（已复现）。
  //   2. 默认（异步）—— 只管云端：查时间戳、冲突询问、按需 pull。
  watch(
    () => treeListStore.activeTreeId,
    (newId, oldId) => {
      // 切树前先取消上一次的待发云同步，否则定时器触发时会去同步「已经切走」的旧树
      cancelPendingSync()
      if (oldId && treeListStore.trees.some(t => t.id === oldId)) saveLoadedTree(oldId)
      if (!newId) return
      // 已是这棵树就不重读 localStorage，避免冲掉内存里尚未落盘的改动
      if (treeStore.loadedTreeId !== newId) treeStore.loadTree(newId)
      onTreeChanged?.()
    },
    { flush: 'sync' }
  )

  watch(
    () => treeListStore.activeTreeId,
    async (newId) => {
      if (!newId) return
      if (!authStore.isLoggedIn) return
      try {
        const cloudTs = await getCloudUpdatedAt(newId)
        if (!cloudTs) return  // 云端无此 tree（本地独有），不 pull
        const localTs = getLocalCloudTs(newId)
        if (localTs && !isCloudUpdatedAtNewer(cloudTs, localTs)) return

        const treeName = treeListStore.trees.find(t => t.id === newId)?.name ?? '当前族谱'
        const owner = isOwner(newId)

        // editor：切过来就提示可以拉取；有未交改动时不得覆盖
        if (!owner) {
          if (editorHasUnsubmitted(newId)) {
            ElMessage.warning('有未交改动，请点顶部状态条先合并')
            return
          }
          const choice = await chooseEditorPull(newId, cloudTs, localTs)
          if (choice === 'pull') await pullEditorCloud(newId)
          return
        }

        const switchBase = localTs
          ? `「${treeName}」云端有更新。`
          : `「${treeName}」云端已有数据，本地还没同步过。`
        const choice = await askSyncConflict({
          message: conflictMessage(newId, { owner, base: switchBase }),
          pullText: '拉取云端',
          pushText: '保留本地',
        })
        if (choice === 'pull') {
          const data = await pullTree(newId)
          await applyCloudData(newId, data)
        } else if (choice === 'push' && !localTs) {
          // 从未同步：保留本地 → 推到云端
          const fd = readFamilyData(newId)
          const res = await pushGuarded(newId, treeName, fd, null)
          if (res) ElMessage.success('已保留本地并上传')
        } else if (choice === 'push') {
          ElMessage.info('已保留本地数据，编辑后会尝试同步')
        }
        // defer：稍后，保持本地视图
      } catch (e) {
        console.warn('[pullTree on switch]', e)
      }
    }
  )

  // ── 登录后完整同步策略 ──────────────────────────────────────
  //
  // 处置顺序与判据（顺序是硬要求：先合并云端与角色，再按「归属」分流本地树）：
  //
  //   1. 合并云端列表：更新 myRole、拉取云端独有的树、被移除的协作树清本地。
  //   2. 本地树按 ownerUserId 分流，不再依赖「云端有没有」去猜：
  //      a. 归属 = 当前账号，云端没有  → 上次退出时上传失败的，静默补传（不再问）
  //      b. 归属 = 其他账号            → 不是你的，清本地并告知
  //      c. 归属 = null（草稿）        → 询问「加入当前账号 / 从本机删除」
  //      d. 归属 = 当前账号，云端也有  → 按时间戳决定 pull / push；
  //         时间戳已对齐但本机有未推送改动时补传
  //
  // 为什么不按「列表差异」猜：未登录时建的草稿、别的账号退出时留下的树、
  // 本账号上传失败的树，三者在本地长得一模一样，猜错就会把别人的数据推成自己的。
  // immediate：App.vue 已先 init 时，进 /app 时 isLoggedIn 已为 true，必须立刻跑一遍
  watch(
    () => authStore.isLoggedIn,
    async (loggedIn) => {
      if (!loggedIn) return
      const myId = authStore.userId
      try {
        // 1. 拉取云端列表（含协作树）
        const cloudTrees = await fetchCloudTrees(myId)
        const cloudMap = new Map(cloudTrees.map(ct => [ct.id, ct]))

        // 2. 合并 myRole / 云端独有 pull / 被移除清本地
        const { activeNeedsReload: removedReload } = await mergeCloudTreeList(cloudTrees)
        let activeNeedsReload = removedReload

        // 3. 本地树按归属分流
        const toRestore  = []  // a. 本账号的、云端没有 → 静默补传
        const foreign    = []  // b. 其他账号的 → 清本地
        const drafts     = []  // c. 草稿 → 询问
        const localSnapshot = [...treeListStore.trees]

        for (const t of localSnapshot) {
          if (cloudMap.has(t.id)) continue          // d. 云端也有：交给第 4 步
          if ((t.myRole || 'owner') !== 'owner') continue  // 协作树不进此分支

          const owner = t.ownerUserId ?? null
          if (owner && owner !== myId) {
            foreign.push(t)
          } else if (owner === myId) {
            // 含空谱：与退出上传一致，保证本机与云端列表对齐
            toRestore.push({ tree: t, summary: localDataSummary(t.id) })
          } else {
            drafts.push({ tree: t, summary: localDataSummary(t.id) })
          }
        }

        // a. 上次退出时上传失败/未完成的，现在补传（已经是你的树，不再询问）
        for (const { tree: t } of toRestore) {
          try {
            const fd = readFamilyData(t.id)
            await pushGuarded(t.id, t.name, fd, null)
          } catch (e) { console.warn('[login sync] restore own tree', t.id, e) }
        }

        // b. 其他账号的树：从本机移除，避免被误推成当前账号的
        if (foreign.length > 0) {
          for (const t of foreign) {
            if (t.id === treeListStore.activeTreeId) activeNeedsReload = true
            treeListStore.deleteTree(t.id)
          }
          ElMessage.info(`已从本地移除 ${foreign.length} 个属于其他账号的族谱`)
        }

        // c. 草稿：询问加入当前账号，还是从本机删除（删除为次要按钮）
        if (drafts.length > 0) {
          // 每棵树一行；弹窗正文按 pre-line 渲染（见 App.vue），
          // 所以这里只写 `\n`、不留行首空格，避免出现悬挂缩进。
          const detail = drafts
            .map(({ tree, summary }) =>
              summary.members > 0
                ? `「${tree.name}」${summary.members} 人${summary.relationships ? `、${summary.relationships} 条关系` : ''}`
                : `「${tree.name}」（尚无成员）`
            )
            .join('\n')

          let join = false
          try {
            await ElMessageBox.confirm(
              '以下族谱是在未登录时创建的，不属于任何账号：\n' +
                `${detail}\n` +
                '加入当前账号后会同步到云端；不加入则从本地删除。',
              '处理本地族谱',
              {
                confirmButtonText: '加入当前账号',
                cancelButtonText: '从本地删除',
                distinguishCancelAndClose: true,
                type: 'info',
              }
            )
            join = true
          } catch (action) {
            // cancel = 明确选择了「从本机删除」；close/esc = 关掉弹窗，保守起见视为删除
            join = false
            void action
          }

          if (join) {
            for (const { tree: t } of drafts) {
              treeListStore.claimTree(t.id, myId)
              try {
                const fd = readFamilyData(t.id)
                await pushGuarded(t.id, t.name, fd, null)
              } catch (e) { console.warn('[login sync] push draft tree', t.id, e) }
            }
          } else {
            for (const { tree: t } of drafts) {
              if (t.id === treeListStore.activeTreeId) activeNeedsReload = true
              treeListStore.deleteTree(t.id)
            }
            ElMessage.info(`已从本地删除 ${drafts.length} 个未归属的族谱`)
          }
        }

        // 4. 两边都有 → 按时间戳决定方向；editor 只拉取，不推送
        for (const ct of cloudTrees) {
          if (!treeListStore.trees.some(t => t.id === ct.id)) continue
          const localTs = getLocalCloudTs(ct.id)
          const treeName = treeListStore.trees.find(t => t.id === ct.id)?.name ?? ct.name
          const owner = (ct.my_role || 'owner') === 'owner'

          // 时间戳已对齐：本机若还有未推送改动则补传；否则只在元数据不一致时补推（仅 owner）
          if (localTs && !isCloudUpdatedAtNewer(ct.updated_at, localTs)) {
            if (!owner) continue
            if (isLocalCloudDirty(ct.id)) {
              // 登录补传：本机还有没上云的改动就一并推上去。
              // 没有闸门，同步会同时把本机已处理的提交结案（pushGuarded 自动带上）。
              try {
                const fd = readFamilyData(ct.id)
                await pushGuarded(ct.id, treeName, fd, localTs)
              } catch (e) {
                console.warn('[login sync] catch up unsynced edits', ct.id, e)
              }
              continue
            }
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

          // editor：登录同步不静默覆盖本机，只提示（切到这棵树时会再问）
          if (!owner) {
            if (ct.id === treeListStore.activeTreeId) {
              ElMessage.info('云端有更新，请在顶部状态条点「先合并」')
            }
            continue
          }

          if (!localTs) {
            const choice = await askSyncConflict({
              message: conflictMessage(ct.id, {
                owner,
                base: `「${treeName}」本地和云端都有数据，且从未同步过。`,
              }),
              pullText: '用云端',
              pushText: '用本地',
                })
            if (choice === 'pull') {
              const data = await pullTree(ct.id)
              persistPulledTree(ct.id, data)
              if (ct.id === treeListStore.activeTreeId) activeNeedsReload = true
            } else if (choice === 'push') {
              try {
                const fd = readFamilyData(ct.id)
                await pushGuarded(ct.id, ct.name, fd, null)
              } catch (e) { console.warn('[login sync] force push on conflict', ct.id, e) }
            }
          } else if (isCloudUpdatedAtNewer(ct.updated_at, localTs)) {
            const choice = await askSyncConflict({
              message: conflictMessage(ct.id, {
                owner,
                base: `「${treeName}」云端比本地新。`,
              }),
              pullText: '用云端',
              pushText: '用本地',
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
    },
    { immediate: true },
  )

  // ── 操作历史：记录「操作前」基线 ────────────────────────────
  //
  // 本地落盘与云同步是两件性质不同的事，必须分开调度：
  //
  //   本地落盘 → 立即执行。实测 200 人（58KB）的整树 stringify 约 0.15ms、
  //              写 localStorage 远低于 1ms；而写操作只发生在弹窗提交这种
  //              低频边界上（没有成员拖拽等高频路径），根本不需要合并。
  //              反过来，若把它也塞进防抖，刷新/关页就会丢掉最后一笔编辑。
  //
  //   云同步   → 防抖合并，且仅 owner。editor 每次编辑若都发请求，
  //              会被服务端以 42501 拒掉（正式树只认 owner 同步）。
  //
  // 早先两者共用一个 500ms 定时器，导致「为了省一次网络请求，把持久化也推迟了」，
  // 并且定时器在页面卸载后仍会触发（跨生命周期泄漏，曾把一个已删除/已换账号的树
  // 推回云端）。现在用 scope dispose + pagehide 收口。
  const SYNC_DEBOUNCE_MS = 800

  function cloneGraphState() {
    return {
      members:       JSON.parse(JSON.stringify(treeStore.members)),
      relationships: JSON.parse(JSON.stringify(treeStore.relationships)),
      titleAliases:  { ...treeStore.titleAliases },
    }
  }

  let baseline = cloneGraphState()
  /** 仅用于「云同步」的防抖；本地保存不走这里 */
  let _syncTimer = null
  let _disposed = false

  /**
   * 立即把当前激活树落盘。
   * 树可能已被移除（离开协作 / 被 owner 移除 / 换账号），此时不能再用旧 id 写，
   * 否则会把刚清掉的本地数据键重新写回。
   * @returns {boolean} 是否真的写了
   */
  function saveLocalNow(treeId) {
    if (!treeId) return false
    if (!treeListStore.trees.some(t => t.id === treeId)) return false
    // 内存里装的不是这棵树时不能写：saveTree 用的是当前 members（§4.7）
    return saveLoadedTree(treeId)
  }

  /** 延迟合并云同步请求（唯一需要防抖的那一半） */
  function scheduleCloudSync(treeId) {
    clearTimeout(_syncTimer)
    _syncTimer = setTimeout(() => {
      _syncTimer = null
      if (_disposed) return
      // 防抖窗口内树可能被移除，再校验一次，避免把已删除的树推回云端
      if (!treeListStore.trees.some(t => t.id === treeId)) return
      // editor 没有同步通道：编辑只落本地，等用户点「提交变更」
      if (!isOwner(treeId)) return
      if (authStore.isLoggedIn) syncToCloud(treeId)
    }, SYNC_DEBOUNCE_MS)
  }

  /** 取消待发的云同步（卸载 / 换树时调用，避免定时器跑到下个生命周期） */
  function cancelPendingSync() {
    if (_syncTimer) {
      clearTimeout(_syncTimer)
      _syncTimer = null
    }
  }

  /**
   * 页面即将隐藏/卸载时的兜底：本地同步写一次。
   * 此时发网络请求不可靠，所以不在这里推云。
   * 若防抖推送还没发出，记下脏标记，下次登录在时间戳已对齐时补传。
   */
  function flushLocalSave() {
    const treeId = treeListStore.activeTreeId
    if (!treeId) return
    saveLocalNow(treeId)
    if (_syncTimer && isOwner(treeId) && !treeListStore.isDraft(treeListStore.trees.find(t => t.id === treeId))) {
      markLocalCloudDirty(treeId)
    }
  }

  watch(
    () => [treeStore.members, treeStore.relationships, treeStore.titleAliases],
    () => {
      const treeId = treeListStore.activeTreeId
      if (!treeId) return

      // 预览（§8.3.1）只改内存作展示：不落盘、不入历史、不推云端。
      // 判定读 store 这一处唯一真相（useChangePreview 在改树前就已写入）。
      // 取消预览的还原那一次也要跳过同步，否则会推一次版本号前进的空改动。
      //
      // 抑制标记在「程序性装载」分支之前消费：退出预览的还原可能被标成
      // programmaticLoad（Home 卸载时）或不被标（退出预览时），
      // 放在这里才能保证任何路径下都不会把标记漏下来 —— 漏下来的后果是
      // 下一次真实编辑被误判成「预览还原」，静默不同步。
      const previewSkip = consumePreviewSyncSuppression(treeId)

      // 程序性装载（loadTree）不是用户编辑：只落本地盘，绝不推云端。
      // 否则每次刷新/切树都会 push_tree 一次，云端版本号在无人改动时自己前进。
      const isLoad = treeStore.consumeProgrammaticLoad()
      if (isLoad) {
        baseline = cloneGraphState()
        saveLocalNow(treeId)
        return
      }

      const desc = treeStore.consumeActionDesc()
      // 有操作描述时，立刻把「变更前」基线入栈；暂停记史（恢复/试跑）时只丢弃描述
      if (desc && !isHistoryPaused()) {
        pushSnapshot(treeId, desc, baseline)
      }
      baseline = cloneGraphState()

      if (changeReviewStore.previewFor(treeId) || previewSkip) return

      // 1. 本地：立即落盘（Vue 的 watcher 已按 tick 合并同一轮的多处改动，
      //    所以「立即」不会变成每个字段都写一次文件）
      const saved = saveLocalNow(treeId)

      // 2. 云端：延迟合并（仅 owner）。先记下脏标记，关页打断防抖后登录还能补传。
      if (saved && isOwner(treeId) && !treeListStore.isDraft(treeListStore.trees.find(t => t.id === treeId))) {
        markLocalCloudDirty(treeId)
      }
      if (saved && authStore.isLoggedIn && isOwner(treeId)) scheduleCloudSync(treeId)
    },
    { deep: true }
  )

  // 卸载时把定时器收干净；有组件作用域才注册（纯逻辑测试里不会有 scope）
  if (getCurrentScope()) {
    onScopeDispose(() => {
      _disposed = true
      cancelPendingSync()
      flushLocalSave()
    })
  }

  // 关页 / 切后台：同步落盘兜底，防止防抖窗口内关闭导致最后一笔编辑丢失。
  // pagehide 在移动端比 beforeunload 可靠；visibilitychange 覆盖「切后台被系统回收」。
  if (typeof window !== 'undefined') {
    const onPageHide = () => flushLocalSave()
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushLocalSave()
    }
    window.addEventListener('pagehide', onPageHide)
    document.addEventListener('visibilitychange', onVisibilityChange)
    if (getCurrentScope()) {
      onScopeDispose(() => {
        window.removeEventListener('pagehide', onPageHide)
        document.removeEventListener('visibilitychange', onVisibilityChange)
      })
    }
  }

  return {
    handleManualSync,
    /**
     * 供变更包流程复用：把本机图推成正式版，并把本机已处理的提交一并结案。
     *
     * 这也是「单独同步某一棵族谱」的唯一入口（抽屉里的同步按钮）。
     * options 显式传入就按显式清单；否则自动带上本机两份清单。
     */
    syncTree: async (treeId, options = {}) => {
      const tree = treeListStore.trees.find(t => t.id === treeId)
      if (!tree) return null
      // 抽屉看的是 treeId，但画布内存只装得下激活树。不一致就拒绝，
      // 否则会把 A 树的内容推到 B 树名下（push_tree 是整树替换）。
      if (treeId !== treeListStore.activeTreeId || treeStore.loadedTreeId !== treeId) {
        console.warn('[sync] refuse to sync a tree that is not loaded on canvas', treeId)
        return null
      }
      return pushGuarded(treeId, tree.name, {
        members:        treeStore.members,
        relationships:  treeStore.relationships,
        titleAliases:   treeStore.titleAliases,
        dateCalendar:   dateCalendarOf(treeId),
        marriagePolicy: marriagePolicyOf(treeId),
      }, getLocalCloudTs(treeId), options)
    },
    /** 用服务端返回的正式版覆盖本机（合并 / 拉取后） */
    applyCloudData,
  }
}
