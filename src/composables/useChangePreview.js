/**
 * useChangePreview.js
 * owner 侧：把待合提交包临时映到画布，用非正式样式区分，可随时取消（§8.3.1）。
 *
 * 与接受（useChangeReview.applySelection）严格分开：
 *   接受 → 写本地 + 记入本机待同步清单；同步（push_tree）才写状态
 *   预览 → 写本地仅作展示 + 打预览标记；不改云端、不写状态、不推进基线、不进历史
 *
 * 二者共用 useChangeReview.planSelection 的门槛（对齐 / 同作者顺序 / 闭包 / 冲突），
 * 避免「能预览但一接受就失败」这类口径分叉。
 *
 * 与正式写入的快照互斥：已有「已在本机处理、待同步」时不允许预览，
 * 否则两套快照纠缠，取消预览可能把已合并的内容一起还原掉。
 */
import { ElMessage } from 'element-plus'
import { computed, watch } from 'vue'
import { buildPreviewGraph } from '../services/changeApply'
import { pauseHistory, resumeHistory } from '../services/historyService'
import { exitPreview } from '../services/previewSyncSuppression'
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

  const active = computed(() => Boolean(preview.value))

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

    // 预览与「已合并待同步」互斥，两套快照不能并存
    if (review.hasLocalResolved.value) {
      return { ok: false, reason: '需先同步本机已处理的变更，再预览其它提交' }
    }

    // 换包预览：先还原，再按新包重算
    if (active.value) stop({ silent: true })

    const plan = await review.planSelection({ submissionId: subId, items })
    if (!plan.ok) return plan

    const { graph, marks: previewMarks } = buildPreviewGraph(plan.before, plan.planned, {
      implied: plan.implied,
    })

    // 顺序要紧：先把「正在预览」记进 store，再改树。
    // useCloudSync 的 watcher 靠 store 判定预览态，若先改树后登记，
    // 这一轮 watcher 会把预览内容当成用户编辑、落盘并排队推云（§8.3.1）。
    // 快照取自 planSelection 拍下的同一份 before，保证取消后回到原样。
    reviewStore.setPreview(id, subId, previewMarks, plan.before)
    let failure = null
    pauseHistory()
    try {
      try {
        treeStore.members = graph.members
        treeStore.relationships = graph.relationships
        treeStore.titleAliases = { ...graph.titleAliases }
      } catch (e) {
        failure = e
        // 还原也不能进历史（预览不算用户编辑），所以放在同一个暂停区间内
        treeStore.restorePreviewSnapshot(plan.before)
      }
    } finally {
      resumeHistory()
    }

    if (failure) {
      reviewStore.clearPreview()
      return { ok: false, reason: failure?.message ?? '预览失败' }
    }

    return { ok: true, marks: previewMarks }
  }

  /**
   * 取消预览：整图还原到预览前。
   * 还原 / 抑制标记 / 清状态三件事收在 exitPreview 里，与 Home 卸载共用一套。
   * @param {{ silent?: boolean }} [options]
   */
  function stop({ silent = false } = {}) {
    exitPreview(
      { treeStore, reviewStore },
      { treeId: treeId(), snapshot: reviewStore.previewSnapshot, silent },
    )
    if (!silent) ElMessage.info('已取消预览')
    return { ok: true }
  }

  /** 预览中点了接受 / 拒绝 / 同步：先还原，再让调用方走正式流程 */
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
    start,
    stop,
    stopBeforeFormal,
  }
}
