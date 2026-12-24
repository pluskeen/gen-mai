/**
 * 变更审合面板的开关 + 提交包预览（§8.3.1）。
 *
 * 面板只有顶栏状态条一个入口，但画布（Home/FamilyTree）与抽屉分处两棵树，
 * 而同步只能有一个来源（Home 的 useCloudSync）。
 * 用这个极小的 store 做开关，把「谁来开」和「谁来同步」解耦，
 * 避免为了传 prop 把 syncTree 一路往下穿透。
 *
 * treeId 必须等于 activeTreeId：画布内存只装得下一棵树，抽屉看别的树时
 * 接受 / 同步会把内容写到错误的树上（§4.7）。打开前先切树。
 *
 * 状态全在服务端（pending / accepted / rejected），本机只多记一份
 * 「哪些包已合并、待同步」（见 services/localReviewDecisions.js）。
 * 不再需要前端闸门缓存：同步是唯一写路径，而且它自己就会连带结案。
 */

import { defineStore } from 'pinia'
import { ref } from 'vue'
import { dropLocalReviewDecisions } from '../services/localReviewDecisions'

export const useChangeReviewStore = defineStore('change-review', () => {
  const visible = ref(false)
  const treeId = ref(null)

  /** 协作者未对齐云端 → 画布只读（展示层） */
  const editorStale = ref(false)
  /** 协作者刚从云端对齐本机：状态条须重读基线，避免内存快照落后 */
  const cloudAlignSeq = ref(0)

  /**
   * 本机两份审合清单被外部改动（拉取覆盖整树时清空）的计数器。
   *
   * 抽屉里的 `acceptedIds` / `rejectedEntries` 是 ref 副本；清单被清空后
   * 不重读就会拿着过期 id 去同步，把「内容已被冲掉」的包标成 accepted。
   */
  const localDecisionsSeq = ref(0)

  function noteLocalDecisionsChanged() {
    localDecisionsSeq.value += 1
  }

  /**
   * 「整树被覆盖 → 本机两份清单作废 → 通知抽屉重读」的唯一入口。
   *
   * 三步必须一起做，拆开调用迟早会漏掉第三步：清单清空后抽屉里的
   * `acceptedIds` / `rejectedEntries` 还是 ref 副本，不重读就会拿着
   * 「内容已被冲掉」的包 id 去同步，把包标成 accepted 而正式版里没有内容。
   * 所以清盘与广播绑死在这里，调用方只需要记住这一个方法。
   *
   * @param {string} treeId
   */
  function dropLocalDecisions(treeId) {
    if (!treeId) return
    dropLocalReviewDecisions(treeId)
    noteLocalDecisionsChanged()
  }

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

  /** 协作者画布只读：与当前树一致才生效 */
  function isEditorCanvasReadonly(id) {
    return Boolean(id) && editorStale.value
  }

  function setEditorStale(stale) {
    editorStale.value = Boolean(stale)
  }

  function noteCloudAligned() {
    cloudAlignSeq.value += 1
  }

  function clearCollabGate() {
    editorStale.value = false
  }

  return {
    visible,
    treeId,
    open,
    close,
    setVisible,
    previewTreeId,
    previewSubmissionId,
    previewMarks,
    previewSnapshot,
    previewFor,
    isPreviewing,
    setPreview,
    clearPreview,
    editorStale,
    cloudAlignSeq,
    noteCloudAligned,
    localDecisionsSeq,
    noteLocalDecisionsChanged,
    dropLocalDecisions,
    isEditorCanvasReadonly,
    setEditorStale,
    clearCollabGate,
  }
})
