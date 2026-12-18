import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

/**
 * 变更审合面板的开关 + 协作写路径闸门（§1.1）+ 未发布清单。
 *
 * 三个入口（顶栏状态条、树列表「我的提交」、审合抽屉）需要打开同一个面板，
 * 而 `publish` 只能有一个来源（Home 的 useCloudSync）。
 * 用这个极小的 store 做开关，把「谁来开」和「谁来发布」解耦，
 * 避免为了传 prop 把 publish 一路往下穿透。
 *
 * treeId 是「面板正在看的那棵树」，不一定等于 activeTreeId：
 * 从树列表直接打开另一棵树时不会切换激活树。
 *
 * ── 未发布清单 ──────────────────────────────────────────────
 * 接受只写本机、尚未 push 的包清单必须全应用一份真相：
 * 状态条与审合抽屉各自 `useChangeReview()`，若各持一份会不同步。
 * pendingResolutions / rollbackSnapshot 挂在本 store，按 unpublishedTreeId 归属。
 * push 成功但 resolveAll 未全部完成时，publishedAt 记下那次云端版本号，
 * 清单里剩下的包只需再调记账，不能撤回本机（云端已一致）。
 *
 * ── 闸门语义 ────────────────────────────────────────────────
 * 这里只记录「前端已经确认过」的结论，用于两件事：
 *   1. 已确认 blocked → 别再发注定被拒的推送
 *   2. 协作者只读等展示
 *
 * 权威判定在服务端 push_tree（GM425），所以本 store 默认 'unknown' 不需要
 * 当成「拦截」：状态条没挂载 / 查询失败时，推送照常发，服务端会拒。
 * 只有当状态条明确查到有开放包（blocked）时，前端才会主动短路。
 * 有效期只是为了避免长期沿用过期结论（例如别处已把提交处理掉）。
 */

/** 确认结果的有效期：过期后不再据此短路（服务端仍会兜底） */
export const GATE_TTL_MS = 10_000

export const useChangeReviewStore = defineStore('change-review', () => {
  const visible = ref(false)
  const treeId = ref(null)

  /**
   * 已写入本机、待发布的记账清单。
   * [{ submissionId, itemIds: [] }]
   * 只属于 unpublishedTreeId；换激活树时由状态条 clearUnpublished。
   */
  const unpublishedTreeId = ref(null)
  const pendingResolutions = ref([])
  /** 第一次写入本机前的快照；发布失败 / 撤回时整批回滚 */
  const rollbackSnapshot = ref(null)
  /**
   * push 已成功、尚有包未记账时的云端 updated_at。
   * 有值则只能「确认接受」，不可撤回本机、不可再追加未发布写入。
   */
  const publishedAt = ref(null)

  const unpublishedCount = computed(() =>
    pendingResolutions.value.reduce((sum, entry) => sum + (entry.itemIds?.length ?? 0), 0),
  )

  const hasUnpublished = computed(() => unpublishedCount.value > 0)

  function pendingResolutionsFor(id) {
    if (!id || unpublishedTreeId.value !== id) return []
    return pendingResolutions.value
  }

  function hasUnpublishedFor(id) {
    return Boolean(id) && unpublishedTreeId.value === id && pendingResolutions.value.length > 0
  }

  function unpublishedCountFor(id) {
    if (!hasUnpublishedFor(id)) return 0
    return unpublishedCount.value
  }

  function publishedAtFor(id) {
    if (!id || unpublishedTreeId.value !== id) return null
    return publishedAt.value
  }

  /** 本树是否处于「已发布、待记账」 */
  function needsRecordFor(id) {
    return Boolean(publishedAtFor(id) && hasUnpublishedFor(id))
  }

  function clearUnpublished() {
    unpublishedTreeId.value = null
    pendingResolutions.value = []
    rollbackSnapshot.value = null
    publishedAt.value = null
  }

  /**
   * @param {string} id
   * @param {{ submissionId: string, itemIds: any[] }} entry
   * @param {object | null} [snapshot] 仅首次写入时传入，之后忽略
   */
  function appendPendingResolution(id, entry, snapshot = null) {
    if (!id || !entry?.submissionId) return
    if (unpublishedTreeId.value && unpublishedTreeId.value !== id) {
      clearUnpublished()
    }
    unpublishedTreeId.value = id
    if (!rollbackSnapshot.value && snapshot) {
      rollbackSnapshot.value = snapshot
    }
    pendingResolutions.value = [...pendingResolutions.value, entry]
  }

  /**
   * push 成功：丢掉回滚快照（云端已一致，不能再撤），记下版本供只记账重试。
   * @param {string} id
   * @param {string} at
   */
  function markPublished(id, at) {
    if (!id || !at || unpublishedTreeId.value !== id) return
    publishedAt.value = at
    rollbackSnapshot.value = null
  }

  /** 记账部分成功后，只保留仍失败的包 */
  function retainPendingResolutions(id, entries) {
    if (!id || unpublishedTreeId.value !== id) return
    pendingResolutions.value = Array.isArray(entries) ? [...entries] : []
    if (pendingResolutions.value.length === 0) {
      clearUnpublished()
    }
  }

  /** 最近一次确认过的树与结论 */
  const gateTreeId = ref(null)
  const gateState = ref('unknown') // unknown | clear | blocked
  const gateVerifiedAt = ref(0)
  const gateOpenCount = ref(0)

  /** 协作者未对齐云端 → 画布只读（展示层） */
  const editorStale = ref(false)
  /** 仍有未处理开放包 → 「立即发布」置灰（展示层） */
  const reviewPublishBlocked = ref(false)

  // ── 提交包预览（§8.3.1）────────────────────────────────────
  // 预览是纯展示态：整包临时映到画布、可用虚线区分、随时取消。
  // 状态挂 store 是因为画布（Home/FamilyTree）与抽屉各在一处，
  // 且同一时刻只允许一个包处于预览。
  /** 正在预览的树 id；null = 没有预览 */
  const previewTreeId = ref(null)
  /** 正在预览的提交包 id */
  const previewSubmissionId = ref(null)
  /**
   * 预览标记：哪些成员 / 关系是「新增 / 变化 / 待删除」。
   * { memberAdded, memberChanged, memberRemoved, relationAdded, relationChanged, relationRemoved }
   */
  const previewMarks = ref(null)
  /** 预览前的本机图；取消预览时用它整图还原 */
  const previewSnapshot = ref(null)

  function previewFor(id) {
    if (!id || previewTreeId.value !== id) return null
    return {
      treeId: previewTreeId.value,
      submissionId: previewSubmissionId.value,
      marks: previewMarks.value,
      /** 预览前的本机图：取消预览用它还原，同时作为「待提交」diff 的对照 */
      snapshot: previewSnapshot.value,
    }
  }

  function isPreviewing(id, submissionId = null) {
    if (!id || previewTreeId.value !== id) return false
    if (submissionId == null) return true
    return previewSubmissionId.value === submissionId
  }

  function setPreview(id, submissionId, marks, snapshot) {
    previewTreeId.value = id ?? null
    previewSubmissionId.value = submissionId ?? null
    previewMarks.value = marks ?? null
    previewSnapshot.value = snapshot ?? null
  }

  function clearPreview() {
    previewTreeId.value = null
    previewSubmissionId.value = null
    previewMarks.value = null
    previewSnapshot.value = null
  }

  function open(id) {
    treeId.value = id ?? null
    visible.value = true
  }

  function close() {
    visible.value = false
  }

  function setVisible(next) {
    visible.value = Boolean(next)
  }

  /**
   * 记录一次「已确认」的闸门结论。
   * blocked 的含义：这次常规 push 不该发 —— 要么服务端会拒（仍有开放包），
   * 要么产品上要求先走审合「立即发布」（已接受写入但还没发布）。
   * @param {string} id
   * @param {{ blocked: boolean, openCount?: number, at?: number }} result
   */
  function markGateVerified(id, { blocked, openCount = 0, at = Date.now() } = {}) {
    if (!id) return
    gateTreeId.value = id
    gateState.value = blocked ? 'blocked' : 'clear'
    gateVerifiedAt.value = at
    gateOpenCount.value = openCount
  }

  /** 查询失败等：结论不可信，回到「未知」 */
  function markGateUnknown() {
    gateState.value = 'unknown'
    gateVerifiedAt.value = 0
    gateOpenCount.value = 0
  }

  /** 当前树的闸门快照；换树后自动视为未知 */
  function gateFor(id) {
    if (!id || gateTreeId.value !== id) {
      return { state: 'unknown', verifiedAt: 0, openCount: 0 }
    }
    return {
      state: gateState.value,
      verifiedAt: gateVerifiedAt.value,
      openCount: gateOpenCount.value,
    }
  }

  /** 只有「新鲜且确认 blocked」才算确定要拦；其余交给服务端 */
  function isGateBlocked(id, ttl = GATE_TTL_MS) {
    const gate = gateFor(id)
    if (gate.state !== 'blocked') return false
    return Date.now() - gate.verifiedAt < ttl
  }

  /** 协作者画布只读：与闸门同一棵树才生效 */
  function isEditorCanvasReadonly(id) {
    return Boolean(id) && gateTreeId.value === id && editorStale.value
  }

  /** 状态条一次写入展示层标记（不改变 gateState 结论） */
  function setCollabGate(id, {
    editorStale: stale = false,
    reviewPublishBlocked: reviewBlocked = false,
  } = {}) {
    gateTreeId.value = id ?? null
    editorStale.value = Boolean(stale)
    reviewPublishBlocked.value = Boolean(reviewBlocked)
  }

  function clearCollabGate() {
    gateTreeId.value = null
    gateState.value = 'unknown'
    gateVerifiedAt.value = 0
    gateOpenCount.value = 0
    editorStale.value = false
    reviewPublishBlocked.value = false
  }

  return {
    visible,
    treeId,
    open,
    close,
    setVisible,
    unpublishedTreeId,
    pendingResolutions,
    rollbackSnapshot,
    publishedAt,
    unpublishedCount,
    hasUnpublished,
    pendingResolutionsFor,
    hasUnpublishedFor,
    unpublishedCountFor,
    publishedAtFor,
    needsRecordFor,
    clearUnpublished,
    appendPendingResolution,
    markPublished,
    retainPendingResolutions,
    previewTreeId,
    previewSubmissionId,
    previewMarks,
    previewSnapshot,
    previewFor,
    isPreviewing,
    setPreview,
    clearPreview,
    gateTreeId,
    gateState,
    gateVerifiedAt,
    gateOpenCount,
    editorStale,
    reviewPublishBlocked,
    markGateVerified,
    markGateUnknown,
    gateFor,
    isGateBlocked,
    isEditorCanvasReadonly,
    setCollabGate,
    clearCollabGate,
  }
})
