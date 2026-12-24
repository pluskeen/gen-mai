/**
 * useChangeSubmit.js
 * 协作者侧：算差异、提交变更包、判断是否需要先合并。
 *
 * 状态机（文档 §8.2）：
 *   已对齐、无未交改动  → 与云端一致
 *   有未交改动          → N 处待提交
 *   云端已更新          → 先合并（提交置灰）
 *   有被拒条目          → 有 N 条被拒绝
 *
 * 关键：时间戳一律字符串比较。`trees.updated_at` 是微秒精度，
 * 只要经过一次 new Date() 就永久 BASE_STALE。
 */
import { computed, ref } from 'vue'
import { applyItems } from '../services/changeApply'
import { clearSubmittedBase, getSubmittedBase, saveSubmittedBase } from '../services/changeBase'
import { diffGraphs } from '../services/changeDiff'
import { listAllChanges } from '../services/changeList'
import {
  ChangeSubmitError,
  chunkSubmissionItems,
  isOwnerUnuploadedTreeNotFound,
  submitChanges,
} from '../services/changeSubmit'
import { markRejectedSeen, unreadRejectedCount } from '../services/rejectedSeen'
import { dropLocalReviewDecisions } from '../services/localReviewDecisions'
import {
  getCloudUpdatedAt,
  getLocalCloudHash,
  getLocalCloudTs,
  pullTree,
  setLocalCloudHash,
  setLocalCloudTs,
} from '../services/syncService'
import { validateFamilyData } from '../utils/validators/index.js'
import { useTreeStore } from '../stores/treeStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useChangeReviewStore } from '../stores/changeReviewStore'

/** 编辑页顶部状态条的形态 */
export const CHANGE_STATUS = Object.freeze({
  SYNCED:    'synced',    // 与云端一致（无未交改动，也没有在等审合的包）
  DIRTY:     'dirty',     // 有未交改动
  STALE:     'stale',     // 云端已更新，需先合并
  REJECTED:  'rejected',  // 有被拒绝的条目
  SUBMITTED: 'submitted', // 已提交，等维护人审合
})

export function useChangeSubmit(treeId) {
  const treeStore = useTreeStore()
  const treeListStore = useTreeListStore()
  const changeReviewStore = useChangeReviewStore()

  const base           = ref(null)
  const cloudUpdatedAt = ref(null)
  /** 云端当前内容指纹；陈旧判定用它与基线里的 cloudHash 比较 */
  const cloudHash      = ref(null)
  const loading        = ref(false)
  const submitting     = ref(false)
  const rejectedCount  = ref(0)
  /**
   * 已提交、仍在等维护人审合的条目数。
   * 提交后本机 diff 会清零（基线已推进），但对用户来说改动并没有生效，
   * 这里若显示「与云端一致」是误导 —— 必须能看出「还在等审合」。
   */
  const awaitingCount  = ref(0)
  /**
   * 最近的「我的提交」列表（editor 视角，含已结案的）。
   * 状态条打开「我的提交」时用它标记已读：owner 的列表走 useChangeReview，
   * editor 的那份只有这里查得到（否则按空数组标记，提示永远清不掉，见 §10.3）。
   */
  const mySubmissions = ref([])
  const lastError      = ref(null)
  /**
   * 最近一次提交前校验的结果（errors / warnings / issues）。
   * 与编辑页徽标同源：都来自 validateFamilyData，规则只在那一处维护。
   * 提交时 error 阻断、warning 放行，这里留给 UI 提示。
   */
  const validationIssues = ref({ errors: [], warnings: [], issues: [] })

  function currentTreeId() {
    const raw = treeId
    if (typeof raw === 'function') return raw()
    if (raw && typeof raw === 'object' && 'value' in raw) return raw.value
    return raw
  }

  /** 树还在本机：列表里有，或正文键还在。退出登录会把两者一起清掉。 */
  function treeStillLocal(id) {
    if (!id) return false
    if (treeListStore.trees.some(t => t.id === id)) return true
    return localStorage.getItem(`zu_pu_tree_${id}`) != null
  }

  /**
   * 把 ref 对齐到「当前这棵树」。
   * 切换族谱后必须重算：否则 A 树的基线会被拿去 diff B 树，
   * B 树整棵都会被判成新增/删除。ChangeStatusBar 是常驻组件，
   * 只在 setup 时读一次会一直停在最初那棵树上。
   */
  function syncToCurrentTree() {
    const id = currentTreeId()
    if (!id) {
      base.value = null
      cloudUpdatedAt.value = null
      cloudHash.value = null
      rejectedCount.value = 0
      return
    }
    base.value = getSubmittedBase(id)
    cloudUpdatedAt.value = getLocalCloudTs(id)
    cloudHash.value = getLocalCloudHash(id)
  }

  syncToCurrentTree()

  /** 当前本机工作副本（不含时间戳，diff 不比较它们） */
  function workingGraph() {
    // 预览（§8.3.1）：画布上是「临时应用后的图」，不能参与待提交 diff。
    // 用预览快照（= 预览前的正式副本）代替，diff 保持为零。
    const id = currentTreeId()
    const preview = id ? changeReviewStore.previewFor(id) : null
    if (preview?.snapshot) {
      return {
        members:       preview.snapshot.members,
        relationships: preview.snapshot.relationships,
        titleAliases:  preview.snapshot.titleAliases,
      }
    }
    return {
      members:       treeStore.members,
      relationships: treeStore.relationships,
      titleAliases:  treeStore.titleAliases,
    }
  }

  /**
   * 没有基线时用「当前本机树 + 当前云端时间戳」初始化。
   * 语义上等价于「刚拉取完，还没改」，保证第一次编辑能算出一份完整 diff。
   *
   * ⚠ 硬前提：treeStore 内存里必须已经是这棵树的数据。
   * treeStore 不持久化，页面刷新后 members 先是 []，要等 loadTree() 才装载。
   * 若在装载前建基线，基线会固化成空图，随后装载出的整棵树全被判成「新增」
   * ——表现为「刚接受邀请就 27 处待提交」（27 = 14 人 + 13 条关系，已实测复现）。
   */
  function ensureBase() {
    const id = currentTreeId()
    if (!id) return null
    if (base.value) return base.value
    // 内存里还不是这棵树 → 拒绝建基线，等 loadTree 之后再说
    if (treeStore.loadedTreeId !== id) return null
    const cloudTs = getLocalCloudTs(id)
    if (!cloudTs) return null
    const graph = workingGraph()
    const snapshot = {
      cloudUpdatedAt: cloudTs,
      cloudHash:      getLocalCloudHash(id),
      members:        JSON.parse(JSON.stringify(graph.members)),
      relationships:  JSON.parse(JSON.stringify(graph.relationships)),
      titleAliases:   { ...graph.titleAliases },
    }
    saveSubmittedBase(id, snapshot)
    base.value = snapshot
    return snapshot
  }

  /** 未交改动（工作副本 vs 基线） */
  const pendingItems = computed(() => {
    if (!base.value) return []
    return diffGraphs(base.value, workingGraph())
  })

  const pendingCount = computed(() => pendingItems.value.length)

  /**
   * 基线落后于云端正式版：必须合并后才能提交。
   *
   * 判据是内容指纹，不是时间戳。时间戳曾被「无变化的推送」推进
   * （loadTree 触发的自动 push），导致一切包都显得陈旧。
   * 任一侧缺指纹时回退到时间戳，兼容迁移前的历史数据。
   */
  const isStale = computed(() => {
    if (!base.value) return false
    if (base.value.cloudHash && cloudHash.value) {
      return base.value.cloudHash !== cloudHash.value
    }
    if (!cloudUpdatedAt.value) return false
    return base.value.cloudUpdatedAt !== cloudUpdatedAt.value
  })

  const status = computed(() => {
    if (rejectedCount.value > 0) return CHANGE_STATUS.REJECTED
    if (isStale.value) return CHANGE_STATUS.STALE
    if (pendingCount.value > 0) return CHANGE_STATUS.DIRTY
    // 无未交改动但还有包在等审合：改动尚未生效，不能说「与云端一致」
    if (awaitingCount.value > 0) return CHANGE_STATUS.SUBMITTED
    return CHANGE_STATUS.SYNCED
  })

  /** 能否提交：有改动、不落后、不在提交中 */
  const canSubmit = computed(
    () => pendingCount.value > 0 && !isStale.value && !submitting.value,
  )

  /** 提交被禁的原因（一行事实，用于按钮旁提示；不禁用隐藏按钮） */
  const submitBlockedReason = computed(() => {
    if (submitting.value) return '正在提交…'
    if (isStale.value) return '云端已更新，请先合并'
    if (pendingCount.value === 0) return '暂无改动'
    return ''
  })

  /** 已提交、尚未被审合的条目数（只计 status=pending 的包） */
  function countAwaiting(submissions) {
    let sum = 0
    for (const sub of submissions ?? []) {
      if (sub?.status !== 'pending') continue
      sum += sub?.total ?? sub?.items?.length ?? 0
    }
    return sum
  }

  /** 刷新云端版本、在等审合的条数与「被拒绝」数量 */
  async function refresh() {
    const id = currentTreeId()
    if (!id) return
    loading.value = true
    lastError.value = null
    try {
      // 切树后必须先对齐基线，否则会拿上一棵树的基线算这棵树的 diff
      syncToCurrentTree()
      ensureBase()
      cloudUpdatedAt.value = await getCloudUpdatedAt(id)

      const data = await listAllChanges({ treeId: id })
      // 云端当前内容指纹：陈旧判定以此为准（tree-changes 两种形状都带）
      if (typeof data?.contentHash === 'string' && data.contentHash) {
        cloudHash.value = data.contentHash
        // 退出登录 / 删树可能发生在这次查询返回之前。树已经不在列表里时
        // 不得把指纹写回 localStorage，否则会留下 zu_pu_cloud_hash_* 孤儿键。
        if (treeStillLocal(id)) {
          setLocalCloudHash(id, data.contentHash)
        }
      }
      // 按角色两种形状：editor 拿到自己的 submissions，owner 拿到按人分组的 groups。
      // 这一段只服务 editor 的状态条，owner 侧由 useChangeReview 负责。
      const submissions = Array.isArray(data?.submissions) ? data.submissions : []
      mySubmissions.value = submissions
      rejectedCount.value = unreadRejectedCount(submissions, id)
      awaitingCount.value = countAwaiting(submissions)
    } catch (e) {
      const tree = treeListStore.trees.find(t => t.id === id)
      if (isOwnerUnuploadedTreeNotFound(e, {
        myRole: tree?.myRole,
        localCloudTs: getLocalCloudTs(id),
      })      ) {
        rejectedCount.value = 0
        awaitingCount.value = 0
        mySubmissions.value = []
        return
      }
      lastError.value = e
    } finally {
      loading.value = false
    }
  }

  /**
   * 提交变更包。
   * 成功后把「提交后的整树」设为新基线（git commit 语义），
   * 这样已交内容不再出现在下次 diff 里。
   * @returns {Promise<{ submission: object } | null>}
   */
  async function submit() {
    const id = currentTreeId()
    if (!id) return null
    const snapshot = ensureBase()
    if (!snapshot) {
      lastError.value = new ChangeSubmitError('BASE_STALE', '还未拉取过云端版本，请先同步')
      throw lastError.value
    }
    if (!canSubmit.value) {
      lastError.value = new ChangeSubmitError('INVALID_PARAMS', submitBlockedReason.value || '没有需要提交的改动')
      throw lastError.value
    }

    // 提交前校验：直接复用编辑页那一套规则（validateFamilyData），
    // 只有 error 阻断，warning 放行 —— 规则本身就在这一处维护。
    const graph = workingGraph()
    const validation = validateFamilyData(
      graph?.members ?? [],
      graph?.relationships ?? [],
      { marriagePolicy: treeListStore.activeMarriagePolicy },
    )
    validationIssues.value = validation
    if (validation.errors.length > 0) {
      lastError.value = new ChangeSubmitError(
        'VALIDATION_FAILED',
        validation.errors[0].message,
        validation,
      )
      throw lastError.value
    }

    submitting.value = true
    lastError.value = null
    // 提交条数必须在推进基线之前取：基线一推进，pendingItems 立刻重算成 0
    const items = pendingItems.value
    const chunks = chunkSubmissionItems(items)
    let submittedCount = 0
    let lastResult = null
    let currentBase = {
      cloudUpdatedAt: snapshot.cloudUpdatedAt,
      cloudHash:      snapshot.cloudHash ?? cloudHash.value ?? null,
      members:        JSON.parse(JSON.stringify(snapshot.members ?? [])),
      relationships:  JSON.parse(JSON.stringify(snapshot.relationships ?? [])),
      titleAliases:   { ...(snapshot.titleAliases ?? {}) },
    }
    try {
      for (const chunk of chunks) {
        lastResult = await submitChanges({
          treeId:          id,
          basedOnUpdatedAt: currentBase.cloudUpdatedAt,
          basedOnHash:     currentBase.cloudHash ?? cloudHash.value ?? null,
          items:           chunk,
        })
        const applied = applyItems(currentBase, chunk)
        currentBase = {
          cloudUpdatedAt: currentBase.cloudUpdatedAt,
          cloudHash:      currentBase.cloudHash,
          members:        applied.graph.members,
          relationships:  applied.graph.relationships,
          titleAliases:   { ...applied.graph.titleAliases },
        }
        saveSubmittedBase(id, currentBase)
        base.value = currentBase
        submittedCount += chunk.length
        awaitingCount.value += chunk.length
      }
      return { ...lastResult, submittedCount, batchCount: chunks.length }
    } catch (e) {
      lastError.value = e
      if (submittedCount > 0) {
        e.submittedCount = submittedCount
        e.remainingCount = items.length - submittedCount
      }
      throw e
    } finally {
      submitting.value = false
    }
  }

  /** 打开「我的提交」后，把当前拒绝包记为已读，状态条不再挂旧提示 */
  function acknowledgeRejected(submissions = []) {
    const id = currentTreeId()
    if (!id) return
    const ids = (submissions ?? [])
      .filter(s => s?.status === 'rejected' && s.id)
      .map(s => s.id)
    markRejectedSeen(id, ids)
    rejectedCount.value = unreadRejectedCount(submissions, id)
  }

  /**
   * 打开「我的提交」后调用：先按最新云端结果刷新，再把拒绝包记为已读。
   *
   * 必须先刷再标记：打开抽屉这一刻可能还没跑过轮询，或用户刚提交完才变 rejected，
   * 此时 ref 里的快照是空的或旧的，拿它标记等于什么都没记，提示下一轮原样回来
   * （§10.3 同类问题的时序版本）。
   *
   * @returns {Promise<void>}
   */
  async function acknowledgeRejectedFresh() {
    await refresh()
    acknowledgeRejected(mySubmissions.value)
  }

  /** 拉取正式版成功后调用：基线整体替换为云端快照 */
  function adoptCloudAsBase(cloudGraph, cloudTs, cloudContentHash = null) {
    const id = currentTreeId()
    if (!id) return
    if (!treeStillLocal(id)) return
    const snapshot = {
      cloudUpdatedAt: cloudTs,
      cloudHash:      cloudContentHash ?? null,
      members:        JSON.parse(JSON.stringify(cloudGraph?.members ?? [])),
      relationships:  JSON.parse(JSON.stringify(cloudGraph?.relationships ?? [])),
      titleAliases:   { ...(cloudGraph?.titleAliases ?? {}) },
    }
    saveSubmittedBase(id, snapshot)
    base.value = snapshot
    cloudUpdatedAt.value = cloudTs
    if (cloudContentHash) {
      cloudHash.value = cloudContentHash
      setLocalCloudHash(id, cloudContentHash)
    }
  }

  /**
   * 无本地未交改动时：直接拉云端覆盖本机并替换基线。
   * 有未交改动时不要走这里，应走 ChangeMergeDialog 三方合并。
   *
   * @returns {Promise<{ updatedAt: string, contentHash: string|null } | null>}
   */
  async function pullCleanCloud() {
    const id = currentTreeId()
    if (!id) return null
    // 画布内存只装得上一棵树：装的是别的树时写进去 = 串树（§4.7）
    if (treeStore.loadedTreeId !== id) {
      throw new ChangeSubmitError('INVALID_PARAMS', '请先切换到该族谱再合并')
    }
    if (pendingCount.value > 0) {
      throw new ChangeSubmitError('INVALID_PARAMS', '有未交改动，请先处理合并冲突')
    }
    const cloud = await pullTree(id)
    if (!treeStillLocal(id)) return null
    // 程序性装载：覆盖本机不等于用户编辑，不记历史、不触发自动同步
    treeStore.programmaticLoad = true
    treeStore.members = cloud.members ?? []
    treeStore.relationships = cloud.relationships ?? []
    treeStore.titleAliases = { ...(cloud.titleAliases ?? {}) }
    treeStore.saveTree(id)
    // 整树覆盖：本机「已接受、待同步」的内容已被云端冲掉，两份清单必须一起作废，
    // 否则下一次同步会把那些包标成 accepted 而正式版里没有内容（见 §6.1）。
    dropLocalReviewDecisions(id)
    changeReviewStore.noteLocalDecisionsChanged()
    setLocalCloudTs(id, cloud.updatedAt)
    adoptCloudAsBase(
      {
        members:       cloud.members,
        relationships: cloud.relationships,
        titleAliases:  cloud.titleAliases,
      },
      cloud.updatedAt,
      cloud.contentHash ?? null,
    )
    return { updatedAt: cloud.updatedAt, contentHash: cloud.contentHash ?? null }
  }

  /** 清掉本地基线（离开协作 / 被移除时） */
  function resetBase() {
    const id = currentTreeId()
    if (id) clearSubmittedBase(id)
    base.value = null
    rejectedCount.value = 0
  }

  return {
    base,
    cloudUpdatedAt,
    cloudHash,
    pendingItems,
    pendingCount,
    isStale,
    status,
    canSubmit,
    submitBlockedReason,
    loading,
    submitting,
    rejectedCount,
    awaitingCount,
    mySubmissions,
    lastError,
    validationIssues,
    refresh,
    submit,
    acknowledgeRejected,
    acknowledgeRejectedFresh,
    adoptCloudAsBase,
    pullCleanCloud,
    resetBase,
    ensureBase,
    syncToCurrentTree,
    }
}
