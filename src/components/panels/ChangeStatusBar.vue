<template>
  <!-- 常驻状态条：编辑页唯一入口。0 待合并且是 owner 时整体不渲染（首次加载中除外） -->
  <div
    v-if="showBar"
    class="change-status-bar"
    :class="[
      `csb--${displayTone}`,
      {
        'csb--loading': isInitialLoading,
        'csb--clickable': canClick,
        'csb--refreshing': statusLoading && hasLoadedOnce,
      },
    ]"
    :role="canClick ? 'button' : undefined"
    :tabindex="canClick ? 0 : undefined"
    @click="handleBarClick"
    @keydown.enter.prevent="handleBarClick"
    @keydown.space.prevent="handleBarClick"
  >
    <!-- 首次查询：只显示 loading 图标 -->
    <span v-if="isInitialLoading" class="csb-spinner" aria-label="加载中"></span>
    <span v-else class="csb-label">{{ displayLabel }}</span>
  </div>

  <ChangeSubmitDialog
    v-model="submitDialogVisible"
    :tree-name="treeName"
    :items="pendingItems"
    :members="treeStore.members"
    :relationships="treeStore.relationships"
    :submitting="submitting"
    @confirm="handleSubmit"
  />

  <ChangeMergeDialog
    v-model="mergeDialogVisible"
    :tree-id="activeTreeId"
    :tree-name="treeName"
    @merged="handleMerged"
  />

  <ChangeReviewDialog
    v-model="reviewVisible"
    :tree-id="reviewStore.treeId ?? activeTreeId"
    :tree-name="reviewTreeName"
    :publish="publish"
    @reviewed="handleReviewed"
    @previewed="handlePreviewed"
  />
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useChangeSubmit } from '../../composables/useChangeSubmit'
import { useChangePreview } from '../../composables/useChangePreview'
import { useChangeReview } from '../../composables/useChangeReview'
import { reviewProgress, reviewProgressLabel } from '../../services/changeReviewOrder'
import { useAuthStore } from '../../stores/authStore'
import { useChangeReviewStore } from '../../stores/changeReviewStore'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeStore } from '../../stores/treeStore'
import { startStatusPoll } from '../../utils/statusPoll'
import ChangeMergeDialog from '../dialogs/ChangeMergeDialog.vue'
import ChangeReviewDialog from '../dialogs/ChangeReviewDialog.vue'
import ChangeSubmitDialog from '../dialogs/ChangeSubmitDialog.vue'

const props = defineProps({
  /** 发布本机正式树（由 Home 的 useCloudSync 提供，避免第二个同步实例） */
  publish: { type: Function, required: true },
})

/** 合并改了本机树之后，Home 需要重跑结构校验并刷新视图 */
const emit = defineEmits(['reviewed', 'previewed'])

const treeStore = useTreeStore()
const treeListStore = useTreeListStore()
const authStore = useAuthStore()

const activeTreeId = computed(() => treeListStore.activeTreeId)
const treeName = computed(() => treeListStore.activeTree?.name ?? '当前族谱')
const role = computed(() => treeListStore.activeMyRole)

const submitState = useChangeSubmit(activeTreeId)
const reviewState = useChangeReview(activeTreeId)
const previewState = useChangePreview(reviewState, activeTreeId)

/** 预览属于画布，抽屉关掉后仍可能在进行 */
const previewActive = computed(() => previewState.active.value)

const {
  pendingItems,
  pendingCount,
  isStale,
  submitting,
  rejectedCount,
  awaitingCount,
  lastError: submitError,
  refresh: refreshSubmit,
  acknowledgeRejected,
} = submitState

const {
  pendingTotal,
  hasUnpublished: reviewHasUnpublished,
  hasUnresolvedOpen,
  updatedAt: reviewUpdatedAt,
  groups: reviewGroups,
  lastError: reviewError,
  refresh: refreshReview,
} = reviewState

const submitDialogVisible = ref(false)
const mergeDialogVisible = ref(false)

/** 全部提交（跨作者），用于算进度文案 */
const allSubmissions = computed(() =>
  reviewGroups.value.flatMap(g => g.submissions ?? []),
)

/** 合并面板可被协作面板 / 树列表打开，用 store 做开关 */
const reviewStore = useChangeReviewStore()
const reviewVisible = computed({
  get: () => reviewStore.visible,
  set: (v) => reviewStore.setVisible(v),
})

/** 抽屉标题跟随被打开的那棵树，而不是当前激活树（从列表点非激活树时会不一致） */
const reviewTreeName = computed(() => {
  const id = reviewStore.treeId
  const tree = id ? treeListStore.trees.find(t => t.id === id) : null
  return tree?.name ?? treeName.value
})

const statusLoading = ref(false)
const hasLoadedOnce = ref(false)
/** 展示用文案：刷新完成后再替换，避免异步查询时文案突兀跳变 */
const displayLabel = ref('')
const displayTone = ref('synced')

const isInitialLoading = computed(() => statusLoading.value && !hasLoadedOnce.value)

/** 查询失败：保留可点重试的入口（失败时不能静默变成「没有待合」） */
const refreshFailed = ref(false)

/** 物化被跳过的提示去重标记（`treeId:submissionIds`） */
const materializeHinted = ref(null)

const contentVisible = computed(() => {
  if (!activeTreeId.value) return false
  if (refreshFailed.value) return true
  if (role.value === 'editor') return true
  // 预览可能是在抽屉里打开的；抽屉关掉后仍要能从状态条退出预览
  if (previewActive.value) return true
  return pendingTotal.value > 0 || reviewHasUnpublished.value
})

const showBar = computed(() => {
  if (!activeTreeId.value) return false
  // 切树 / 首载：先占位，查完再按结果收敛，避免文案空窗或突兀跳变
  if (!hasLoadedOnce.value) return true
  return contentVisible.value
})

const canClick = computed(() => hasLoadedOnce.value && contentVisible.value && !isInitialLoading.value)

const liveTone = computed(() => {
  if (refreshFailed.value) return 'warn'
  if (previewActive.value) return 'preview'
  if (reviewHasUnpublished.value) return 'warn'
  if (role.value === 'owner') return 'pending'
  if (isStale.value) return 'warn'
  if (rejectedCount.value > 0) return 'muted'
  if (pendingCount.value > 0) return 'dirty'
  if (awaitingCount.value > 0) return 'submitted'
  return 'synced'
})

/** 协作者可同时展示多项（如「3 条待合并 · 2 处待提交」），不再互斥盖住 */
const liveLabel = computed(() => {
  if (refreshFailed.value) return '状态查询失败，点击重试'
  // 预览优先：用户刚点了预览，画布是临时态，先告诉他怎么退出
  if (previewActive.value) return '预览中 · 未写入正式流程'
  if (reviewHasUnpublished.value) {
    // 部分处理 → 「N 条已合并，M 条待合并」；全部处理 → 「N 条已合并，待发布」
    return reviewProgressLabel(
      reviewProgress(allSubmissions.value, reviewUpdatedAt.value),
    )
  }
  if (role.value === 'owner') {
    return pendingTotal.value > 0 ? `${pendingTotal.value} 条待合并` : '与云端一致'
  }
  const parts = []
  if (isStale.value) parts.push('云端已更新，需先合并')
  if (rejectedCount.value > 0) parts.push('有变更被拒绝')
  if (awaitingCount.value > 0) parts.push(`${awaitingCount.value} 条待合并`)
  if (pendingCount.value > 0) parts.push(`${pendingCount.value} 处待提交`)
  return parts.length ? parts.join(' · ') : '与云端一致'
})

/** §1.1：把闸门结论与展示标记同步到 store，供 Home / useCloudSync 使用 */
function syncCollabGate() {
  const id = activeTreeId.value
  if (!id) {
    reviewStore.clearCollabGate()
    return
  }
  // 查询失败时结论不可信：展示标记清空，闸门交回服务端判定
  if (refreshFailed.value) {
    reviewStore.setCollabGate(id, { editorStale: false, reviewPublishBlocked: false })
    reviewStore.markGateUnknown()
    return
  }
  reviewStore.setCollabGate(id, {
    editorStale: role.value === 'editor' && isStale.value,
    // pending 与待发布 accepted 都要拦常规同步；此标记无 TTL，补上 isGateBlocked 过期后的窗口
    reviewPublishBlocked: role.value === 'owner' && (hasUnresolvedOpen.value || reviewHasUnpublished.value),
  })
  // owner 的实际结论：有待合包或未发布接受，就禁止常规 push
  if (role.value === 'owner') {
    reviewStore.markGateVerified(id, {
      blocked: pendingTotal.value > 0 || reviewHasUnpublished.value,
      openCount: pendingTotal.value > 0 ? 1 : 0,
    })
  } else {
    reviewStore.markGateUnknown()
  }
}

function commitDisplay() {
  displayLabel.value = liveLabel.value
  displayTone.value = liveTone.value
}

/**
 * 跨设备物化（§11.4 ③）：本机可能落后于「已接受未发布」的包。
 *
 * 只在 owner 且已对齐云端时执行 —— 不对齐说明本机有自己的改动，
 * 这时贸然重放会覆盖用户正在编辑的内容，交给用户手动同步。
 * materializeGraph 内部已保证幂等，重复执行不会重复写入。
 */
async function materializeAccepted() {
  // 预览中不能动正式图：快照是按预览前的图拍的
  if (previewActive.value) return
  if (!reviewState.hasPendingMaterialize.value) {
    materializeHinted.value = null
    return
  }
  if (!reviewState.isAligned()) {
    // 本机有未发布的编辑，不能自动补写；提示一次，避免用户完全察觉不到
    hintMaterializeBlocked()
    return
  }
  const result = await reviewState.materializeLocal()
  if (result?.applied?.length) {
    // 物化改变了本机树，通知外层重排 / 重跑校验
    emit('reviewed')
  }
  if (result?.skipped?.length) {
    ElMessage.warning('有已接受的变更无法写入本地，请打开合并面板查看')
  }
}

/** 物化被跳过时提示一次（同一棵树同一批包只提示一次） */
function hintMaterializeBlocked() {
  const id = activeTreeId.value
  const signature = `${id}:${reviewState.pendingMaterialize.value.map(s => s.id).join(',')}`
  if (materializeHinted.value === signature) return
  materializeHinted.value = signature
  ElMessage.info('另有已接受的变更未写入本机，同步后可补齐')
}

/** 整条可点：按当前状态打开对应面板；查询失败则重试 */
function handleBarClick() {
  if (refreshFailed.value) {
    refreshAll()
    return
  }
  if (!canClick.value) return

  // 预览中：状态条就是「退出预览」的入口（抽屉关掉后仍可取消）
  if (previewActive.value) {
    reviewStore.open(activeTreeId.value)
    return
  }

  if (reviewHasUnpublished.value) {
    reviewStore.open(activeTreeId.value)
    return
  }
  if (role.value === 'owner') {
    if (pendingTotal.value > 0) reviewStore.open(activeTreeId.value)
    return
  }
  // 多项并存时：优先处理云端落后 → 本地待提交 → 其余看「我的提交」
  if (isStale.value) {
    // 无本地未交改动：直接拉云端，不必走「先合并再提交」三步确认
    if (pendingCount.value === 0) {
      silentMergeCloud()
      return
    }
    mergeDialogVisible.value = true
    return
  }
  if (pendingCount.value > 0) {
    submitDialogVisible.value = true
    return
  }
  reviewStore.open(activeTreeId.value)
}

async function refreshAll({ silent = false } = {}) {
  if (!activeTreeId.value) return
  // 会话还在恢复：先等登录态，避免未带 token 去查 list
  if (authStore.loading) {
    if (!hasLoadedOnce.value) statusLoading.value = true
    return
  }
  // 未登录没有云端协作列表可查；查了会变成「状态查询失败」
  if (!authStore.isLoggedIn) {
    submitError.value = null
    reviewError.value = null
    refreshFailed.value = false
    statusLoading.value = false
    hasLoadedOnce.value = true
    commitDisplay()
    return
  }
  // 后台轮询不打断当前展示；首载 / 切树 / 手动刷新仍走 loading
  if (!silent || !hasLoadedOnce.value) {
    statusLoading.value = true
    if (!hasLoadedOnce.value) {
      displayLabel.value = ''
      displayTone.value = 'synced'
    }
  }
  try {
    await refreshSubmit()
    if (role.value === 'owner') await refreshReview()
    // refreshReview 失败时会记录 lastError，但不抛错；两处都要看
    const failed = Boolean(submitError.value) || Boolean(reviewError.value)
    refreshFailed.value = failed
    if (!failed && role.value === 'owner') {
      await materializeAccepted()
    }
    commitDisplay()
  } catch (e) {
    console.warn('[change status] refresh', e)
    refreshFailed.value = true
    displayLabel.value = '状态查询失败，点击重试'
    displayTone.value = 'warn'
  } finally {
    statusLoading.value = false
    hasLoadedOnce.value = true
  }
}

let stopStatusPoll = null

function pollStatus() {
  if (!authStore.isLoggedIn || !activeTreeId.value) return
  if (statusLoading.value) return
  refreshAll({ silent: true })
}

onMounted(() => {
  stopStatusPoll = startStatusPoll({ onTick: pollStatus })
})

onUnmounted(() => {
  stopStatusPoll?.()
  stopStatusPoll = null
})

watch(
  () => reviewStore.visible,
  (visible) => {
    if (!visible || role.value !== 'editor') return
    acknowledgeRejected(allSubmissions.value)
  },
)

watch(
  () => reviewStore.cloudAlignSeq,
  (seq, prev) => {
    if (prev === undefined || seq === prev) return
    submitState.syncToCurrentTree()
    refreshAll()
  },
)

watch(
  // loadedTreeId 必须一起观察：treeStore 不持久化，页面加载后 members 先是 []，
  // 要等 loadTree() 才装载。immediate 这次刷新可能跑在装载之前，
  // 那时建不了基线（见 useChangeSubmit.ensureBase 的硬前提）。
  // 若只观察 activeTreeId，装载完成就再没机会建基线，用户真实编辑会被算成 0 改动。
  [activeTreeId, () => treeListStore.activeMyRole, () => treeStore.loadedTreeId],
  (vals, oldVals) => {
    const nextId = vals?.[0]
    const prevId = oldVals?.[0]
    // 切树时预览必须还原（它属于打开它的那棵树）；未发布清单已不存在，
    // 状态全部按查询结果重算。
    if (prevId !== undefined && nextId !== prevId) {
      previewState.stop({ silent: true })
    }
    hasLoadedOnce.value = false
    refreshAll()
  },
  { immediate: true },
)

watch(
  [() => authStore.loading, () => authStore.isLoggedIn],
  ([loading]) => {
    if (loading) return
    hasLoadedOnce.value = false
    refreshAll()
  },
)

watch(
  [
    activeTreeId,
    role,
    isStale,
    pendingTotal,
    reviewHasUnpublished,
    hasUnresolvedOpen,
    refreshFailed,
  ],
  () => { syncCollabGate() },
  { flush: 'sync', immediate: true },
)

// 本地编辑导致 status / pending 变化时同步展示（非远端查询跳变）
watch([liveLabel, liveTone, contentVisible], () => {
  if (statusLoading.value) return
  if (!hasLoadedOnce.value) return
  if (!contentVisible.value) return
  displayLabel.value = liveLabel.value
  displayTone.value = liveTone.value
})

async function handleSubmit() {
  try {
    const result = await submitState.submit()
    submitDialogVisible.value = false
    const batches = result?.batchCount ?? 1
    ElMessage.success(batches > 1 ? `已分成 ${batches} 批提交，等待合并` : '已提交，等待合并')
  } catch (e) {
    if (e?.submittedCount > 0) {
      ElMessage.error(`已提交 ${e.submittedCount} 条，其余 ${e.remainingCount ?? 0} 条未交上：${e?.message ?? '提交失败'}`)
    } else {
      ElMessage.error(e?.message ?? '提交失败')
    }
  }
}

/** 无本地改动时静默合并云端（覆盖本机 + 替换基线） */
async function silentMergeCloud() {
  try {
    await submitState.pullCleanCloud()
    await refreshAll()
    emit('reviewed')
    ElMessage.success('已合并云端更新')
  } catch (e) {
    ElMessage.error(e?.message ?? '合并失败')
  }
}

function handleMerged(payload) {
  mergeDialogVisible.value = false
  // 基线换成刚合并的正式版；本机若保留了未交改动，它们仍相对新基线显示为待提交
  if (payload?.cloudGraph && payload?.cloudUpdatedAt) {
    submitState.adoptCloudAsBase(
      payload.cloudGraph,
      payload.cloudUpdatedAt,
      payload.contentHash ?? null,
    )
  }
  const kept = pendingCount.value
  refreshAll()
  emit('reviewed')
  ElMessage.success(kept > 0 ? `已合并，仍有 ${kept} 处待提交` : '已合并云端更新')
}

async function handleReviewed() {
  await refreshAll()
  // 向上转发：本机树已被合并改动，Home 要重跑校验并刷新视图
  // 未发布状态已由服务端提交状态（accepted + resolved_at > updated_at）驱动，无需再传布尔影子
  emit('reviewed')
}

/** 预览进入 / 退出：本机树只是临时展示变化，不做校验、不触发 reviewed */
function handlePreviewed() {
  emit('previewed')
}

defineExpose({ refreshAll, openReview: () => reviewStore.open(activeTreeId.value) })
</script>

<style scoped>
.change-status-bar {
  position: relative;
  top: auto;
  left: auto;
  transform: none;
  z-index: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 32px;
  min-width: 32px;
  padding: 0 12px;
  border-radius: 10px;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(200, 196, 188, 0.6);
  box-shadow: var(--gm-shadow-sm);
  font-size: 12px;
  font-weight: 500;
  color: var(--gm-text-primary);
  white-space: nowrap;
  transition: opacity 0.18s ease, border-color 0.18s ease, background 0.15s;
  user-select: none;
}

.csb--loading {
  padding: 0;
  width: 32px;
}

.csb--refreshing {
  opacity: 0.78;
}

.csb--clickable {
  cursor: pointer;
}
.csb--clickable:hover {
  background: rgba(255, 255, 255, 0.85);
}

.csb-spinner {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1.5px solid rgba(154, 149, 139, 0.35);
  border-top-color: #3f5c6e;
  animation: csb-spin 0.7s linear infinite;
}

@keyframes csb-spin {
  to { transform: rotate(360deg); }
}

.csb--warn { border-color: rgba(192, 117, 46, 0.45); }
.csb--pending { border-color: rgba(74, 124, 87, 0.4); }
.csb--submitted { border-color: rgba(74, 124, 87, 0.4); }
/* 预览中：虚线勾边，和正式状态（实线）区分开 */
.csb--preview {
  border-style: dashed;
  border-color: var(--gm-preview, #6f8f78);
}

.csb-label {
  font-size: 12px;
  color: var(--gm-text-primary);
  transition: opacity 0.15s ease;
}
</style>
