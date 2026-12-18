/**
 * useChangePreview.js
 * owner 侧：把待审提交包临时映到画布，用非正式样式区分，可随时取消（§8.3.1）。
 *
 * 与接受（useChangeReview.applySelection）严格分开：
 *   接受 → 写本机 + 记 pendingResolutions + 可发布
 *   预览 → 写本机仅作展示 + 打预览标记；不改云端、不记账、不推进基线、不进历史
 *
 * 二者共用 useChangeReview.planSelection 的门槛（对齐 / 同作者顺序 / 闭包 / 冲突），
 * 避免「能预览但一接受就失败」这类口径分叉。
 *
 * 与正式写入的快照互斥：有「已写入本机待发布」时不允许预览，
 * 否则两套快照纠缠，取消预览可能把待发布内容一起还原掉。
 */
import { ElMessage } from 'element-plus'
import { computed, watch } from 'vue'
import { buildPreviewGraph } from '../services/changeApply'
import { pauseHistory, resumeHistory } from '../services/historyService'
import { beginPreview, endPreview } from '../services/previewGuard'
import { useChangeReviewStore } from '../stores/changeReviewStore'
import { useTreeStore } from '../stores/treeStore'

export function useChangePreview(review, treeIdRef) {
  const treeStore = useTreeStore()
  const reviewStore = useChangeReviewStore()

  function treeId() {
    const raw = treeIdRef
    if (typeof raw === 'function') return raw()
    if (raw && typeof raw === 'object' && 'value' in raw) return raw.value
    return raw
  }

  const preview = computed(() => reviewStore.previewFor(treeId()))

  /** 当前预览的提交 id；未预览时为 null */
  const submissionId = computed(() => preview.value?.submissionId ?? null)

  /** 画布用的预览标记；未预览时为空集合语义 */
  const marks = computed(() => preview.value?.marks ?? null)

  const active = computed(() => Boolean(preview.value))

  /** 某个条目 / 成员是否处于「待删除」的幽灵态 */
  const removedMemberIds = computed(() => new Set(marks.value?.memberRemoved ?? []))
  const changedMemberIds = computed(() => new Set(marks.value?.memberChanged ?? []))
  const addedMemberIds = computed(() => new Set(marks.value?.memberAdded ?? []))
  const removedRelationIds = computed(() => new Set(marks.value?.relationRemoved ?? []))
  const changedRelationIds = computed(() => new Set(marks.value?.relationChanged ?? []))
  const addedRelationIds = computed(() => new Set(marks.value?.relationAdded ?? []))

  function isPreviewingSubmission(id) {
    return Boolean(id) && submissionId.value === id
  }

  /**
   * 进入预览：整包临时应用（删除保留幽灵）+ 打标记。
   * @param {{ submissionId: string, items: object[] }} params
   * @returns {Promise<{ ok: boolean, reason?: string }>}
   */
  async function start({ submissionId: subId, items }) {
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }
    if (!subId) return { ok: false, reason: '缺少提交' }

    // 已经在预览同一个包：幂等
    if (isPreviewingSubmission(subId)) return { ok: true }

    // 预览与「已写入本机待发布」互斥，两套快照不能并存
    if (review.hasUnpublished.value || review.needsRecord.value) {
      return { ok: false, reason: '需先发布已写入的变更，再预览其它提交' }
    }

    // 换包预览：先还原，再按新包重算
    if (active.value) stop({ silent: true })

    const plan = await review.planSelection({ submissionId: subId, items })
    if (!plan.ok) return plan

    const { graph, marks: previewMarks } = buildPreviewGraph(plan.before, plan.planned, {
      implied: plan.implied,
    })

    // 快照取自 planSelection 拍下的同一份 before，保证取消后回到原样
    pauseHistory()
    try {
      beginPreview(id)
      treeStore.members = graph.members
      treeStore.relationships = graph.relationships
      treeStore.titleAliases = { ...graph.titleAliases }
      reviewStore.setPreview(id, subId, previewMarks, plan.before)
    } catch (e) {
      endPreview(id)
      review.restoreLocal(plan.before)
      reviewStore.clearPreview()
      return { ok: false, reason: e?.message ?? '预览失败' }
    } finally {
      resumeHistory()
    }

    return { ok: true, marks: previewMarks }
  }

  /**
   * 取消预览：整图还原到预览前。
   * @param {{ silent?: boolean }} [options]
   */
  function stop({ silent = false } = {}) {
    const id = treeId()
    const snapshot = reviewStore.previewSnapshot
    const owned = reviewStore.previewTreeId

    // 只有当前树在预览时才还原，避免把别的树的快照套到本树上
    if (id && owned === id && snapshot) {
      pauseHistory()
      try {
        review.restoreLocal(snapshot)
      } finally {
        resumeHistory()
      }
    }

    endPreview(owned ?? id)
    reviewStore.clearPreview()
    if (!silent) ElMessage.info('已取消预览')
    return { ok: true }
  }

  /** 预览中点了接受 / 拒绝 / 发布：先还原，再让调用方走正式流程 */
  function stopBeforeFormal() {
    if (!active.value) return false
    stop({ silent: true })
    return true
  }

  // 切树：预览只属于打开它的那棵树，切走就还原
  watch(
    () => treeId(),
    (next, prev) => {
      if (next === prev) return
      if (reviewStore.previewTreeId) stop({ silent: true })
    },
    { flush: 'sync' },
  )

  return {
    active,
    submissionId,
    marks,
    preview,
    addedMemberIds,
    changedMemberIds,
    removedMemberIds,
    addedRelationIds,
    changedRelationIds,
    removedRelationIds,
    isPreviewingSubmission,
    start,
    stop,
    stopBeforeFormal,
  }
}
