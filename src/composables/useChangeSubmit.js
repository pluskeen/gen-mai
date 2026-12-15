/**
 * useChangeSubmit.js
 * 协作者侧：算差异、提交变更包、判断是否需要先合并。
 *
 * 状态机（文档 §9.3）：
 *   已对齐、无未交改动  → 与云端一致
 *   有未交改动          → N 处待提交
 *   云端已更新          → 先合并（提交置灰）
 *   有被拒条目          → 有 N 条被拒绝
 *
 * 关键：时间戳一律字符串比较。`trees.updated_at` 是微秒精度，
 * 只要经过一次 new Date() 就永久 BASE_STALE。
 */
import { computed, ref } from 'vue'
import { clearSubmittedBase, getSubmittedBase, saveSubmittedBase } from '../services/changeBase'
import { diffGraphs } from '../services/changeDiff'
import {
  ChangeSubmitError,
  getChange,
  listChanges,
  submitChanges,
  withdrawChange,
} from '../services/changeSubmit'
import { getCloudUpdatedAt, getLocalCloudTs } from '../services/syncService'
import { useTreeStore } from '../stores/treeStore'

/** 编辑页顶部状态条的四种形态 */
export const CHANGE_STATUS = Object.freeze({
  SYNCED:    'synced',    // 与云端一致
  DIRTY:     'dirty',     // 有未交改动
  STALE:     'stale',     // 云端已更新，需先合并
  REJECTED:  'rejected',  // 有被拒绝的条目
})

export function useChangeSubmit(treeId) {
  const treeStore = useTreeStore()

  const base          = ref(getSubmittedBase(treeId.value ?? treeId))
  const cloudUpdatedAt = ref(getLocalCloudTs(treeId.value ?? treeId))
  const loading       = ref(false)
  const submitting    = ref(false)
  const rejectedCount = ref(0)
  const lastError     = ref(null)

  function currentTreeId() {
    const raw = treeId
    if (typeof raw === 'function') return raw()
    if (raw && typeof raw === 'object' && 'value' in raw) return raw.value
    return raw
  }

  /** 当前本机工作副本（不含时间戳，diff 不比较它们） */
  function workingGraph() {
    return {
      members:       treeStore.members,
      relationships: treeStore.relationships,
      titleAliases:  treeStore.titleAliases,
    }
  }

  /**
   * 没有基线时用「当前本机树 + 当前云端时间戳」初始化。
   * 语义上等价于「刚拉取完，还没改」，保证第一次编辑能算出一份完整 diff。
   */
  function ensureBase() {
    const id = currentTreeId()
    if (!id) return null
    if (base.value) return base.value
    const cloudTs = getLocalCloudTs(id)
    if (!cloudTs) return null
    const graph = workingGraph()
    const snapshot = {
      cloudUpdatedAt: cloudTs,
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

  /** 基线落后于云端正式版：必须合并后才能提交 */
  const isStale = computed(() => {
    if (!base.value) return false
    if (!cloudUpdatedAt.value) return false
    return base.value.cloudUpdatedAt !== cloudUpdatedAt.value
  })

  const status = computed(() => {
    if (rejectedCount.value > 0) return CHANGE_STATUS.REJECTED
    if (isStale.value) return CHANGE_STATUS.STALE
    if (pendingCount.value > 0) return CHANGE_STATUS.DIRTY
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

  /** 刷新云端版本与「被拒绝」数量 */
  async function refresh() {
    const id = currentTreeId()
    if (!id) return
    loading.value = true
    lastError.value = null
    try {
      ensureBase()
      cloudUpdatedAt.value = await getCloudUpdatedAt(id)

      const data = await listChanges({ treeId: id, limit: 50 })
      const submissions = data?.submissions ?? []
      rejectedCount.value = submissions.filter(s => s.status === 'rejected').length
    } catch (e) {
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

    submitting.value = true
    lastError.value = null
    try {
      const result = await submitChanges({
        treeId:          id,
        basedOnUpdatedAt: snapshot.cloudUpdatedAt,
        items:           pendingItems.value,
      })

      // 基线推进：提交后的整树成为新基线，云端版本号保持不变
      const graph = workingGraph()
      const nextBase = {
        cloudUpdatedAt: snapshot.cloudUpdatedAt,
        members:        JSON.parse(JSON.stringify(graph.members)),
        relationships:  JSON.parse(JSON.stringify(graph.relationships)),
        titleAliases:   { ...graph.titleAliases },
      }
      saveSubmittedBase(id, nextBase)
      base.value = nextBase
      return result
    } catch (e) {
      lastError.value = e
      throw e
    } finally {
      submitting.value = false
    }
  }

  /** 撤回（仅 pending 整包） */
  async function withdraw(submissionId) {
    const result = await withdrawChange(submissionId)
    await refresh()
    return result
  }

  /** 拉取正式版成功后调用：基线整体替换为云端快照 */
  function adoptCloudAsBase(cloudGraph, cloudTs) {
    const id = currentTreeId()
    if (!id) return
    const snapshot = {
      cloudUpdatedAt: cloudTs,
      members:        JSON.parse(JSON.stringify(cloudGraph?.members ?? [])),
      relationships:  JSON.parse(JSON.stringify(cloudGraph?.relationships ?? [])),
      titleAliases:   { ...(cloudGraph?.titleAliases ?? {}) },
    }
    saveSubmittedBase(id, snapshot)
    base.value = snapshot
    cloudUpdatedAt.value = cloudTs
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
    pendingItems,
    pendingCount,
    isStale,
    status,
    canSubmit,
    submitBlockedReason,
    loading,
    submitting,
    rejectedCount,
    lastError,
    refresh,
    submit,
    withdraw,
    adoptCloudAsBase,
    resetBase,
    ensureBase,
    getChange,
  }
}
