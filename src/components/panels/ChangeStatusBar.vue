<template>
  <!-- 常驻状态条：编辑页唯一入口。0 待审合且是 owner 时整体不渲染 -->
  <div v-if="visible" class="change-status-bar" :class="`csb--${tone}`">
    <span class="csb-dot"></span>
    <span class="csb-label">{{ label }}</span>

    <!-- 有未交改动 / 需要合并 / 有待审合时给主按钮 -->
    <button v-if="primaryAction" class="csb-btn" @click="primaryAction.run">
      {{ primaryAction.text }}
    </button>

    <!-- 落后时提交按钮不隐藏，只置灰并给出原因（§9.1 第 5 条） -->
    <template v-if="role === 'editor' && isStale">
      <button class="csb-btn csb-btn--disabled" disabled>提交变更</button>
      <span class="csb-hint">云端已更新，请先合并</span>
    </template>

    <!-- 已写入本机但未发布：常驻高亮，不能只靠一次 toast -->
    <template v-if="unpublished">
      <button class="csb-btn csb-btn--danger" @click="publishNow">立即发布</button>
      <span class="csb-hint">已写入本机，尚未发布到云端</span>
    </template>
  </div>

  <ChangeSubmitDialog
    v-model="submitDialogVisible"
    :tree-name="treeName"
    :items="pendingItems"
    :members="treeStore.members"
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
  />
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { CHANGE_STATUS, useChangeSubmit } from '../../composables/useChangeSubmit'
import { useChangeReview } from '../../composables/useChangeReview'
import { useChangeReviewStore } from '../../stores/changeReviewStore'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeStore } from '../../stores/treeStore'
import ChangeMergeDialog from '../dialogs/ChangeMergeDialog.vue'
import ChangeReviewDialog from '../dialogs/ChangeReviewDialog.vue'
import ChangeSubmitDialog from '../dialogs/ChangeSubmitDialog.vue'

const props = defineProps({
  /** 发布本机正式树（由 Home 的 useCloudSync 提供，避免第二个同步实例） */
  publish: { type: Function, required: true },
})

/** 审合改了本机树之后，Home 需要重跑结构校验并刷新视图 */
const emit = defineEmits(['reviewed'])

const treeStore = useTreeStore()
const treeListStore = useTreeListStore()

const activeTreeId = computed(() => treeListStore.activeTreeId)
const treeName = computed(() => treeListStore.activeTree?.name ?? '当前族谱')
const role = computed(() => treeListStore.activeMyRole)

const submitState = useChangeSubmit(activeTreeId)
const reviewState = useChangeReview(activeTreeId)

const {
  pendingItems,
  pendingCount,
  isStale,
  status,
  submitting,
  awaitingCount,
  refresh: refreshSubmit,
} = submitState

const { pendingTotal, refresh: refreshReview } = reviewState

const submitDialogVisible = ref(false)
const mergeDialogVisible = ref(false)

/** 审合面板可被协作面板 / 树列表打开，用 store 做开关 */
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

/** 已接受条目写入本机但还没发布：由审合面板置位 */
const unpublished = ref(false)

const visible = computed(() => {
  if (!activeTreeId.value) return false
  if (role.value === 'editor') return true
  return pendingTotal.value > 0 || unpublished.value
})

const tone = computed(() => {
  if (unpublished.value) return 'warn'
  if (role.value === 'owner') return 'pending'
  if (status.value === CHANGE_STATUS.STALE) return 'warn'
  if (status.value === CHANGE_STATUS.DIRTY) return 'dirty'
  if (status.value === CHANGE_STATUS.REJECTED) return 'muted'
  if (status.value === CHANGE_STATUS.SUBMITTED) return 'submitted'
  return 'synced'
})

const label = computed(() => {
  if (unpublished.value) return '已写入本机，尚未发布到云端'
  if (role.value === 'owner') {
    return pendingTotal.value > 0 ? `${pendingTotal.value} 条待审合` : '与云端一致'
  }
  switch (status.value) {
    case CHANGE_STATUS.STALE:     return '云端已更新，需先合并'
    case CHANGE_STATUS.DIRTY:     return `${pendingCount.value} 处待提交`
    case CHANGE_STATUS.REJECTED:  return '有变更被拒绝'
    // 已提交但没生效：不能显示「与云端一致」，否则用户以为改动已经生效
    case CHANGE_STATUS.SUBMITTED: return `${awaitingCount.value} 条待审合`
    default:                      return '与云端一致'
  }
})

const primaryAction = computed(() => {
  if (role.value === 'owner') {
    if (pendingTotal.value <= 0) return null
    return { text: '审合变更', run: () => reviewStore.open(activeTreeId.value) }
  }
  if (status.value === CHANGE_STATUS.STALE) {
    return { text: '先合并', run: () => { mergeDialogVisible.value = true } }
  }
  if (pendingCount.value > 0) {
    return { text: `提交 ${pendingCount.value} 条变更`, run: () => { submitDialogVisible.value = true } }
  }
  if (status.value === CHANGE_STATUS.REJECTED) {
    return { text: '查看', run: () => reviewStore.open(activeTreeId.value) }
  }
  // 等审合时给一条出口：能看到自己交了什么、现在什么状态
  if (status.value === CHANGE_STATUS.SUBMITTED) {
    return { text: '查看', run: () => reviewStore.open(activeTreeId.value) }
  }
  return null
})

async function refreshAll() {
  if (!activeTreeId.value) return
  try {
    await refreshSubmit()
    if (role.value === 'owner') await refreshReview()
  } catch (e) {
    console.warn('[change status] refresh', e)
  }
}

watch(
  // loadedTreeId 必须一起观察：treeStore 不持久化，页面加载后 members 先是 []，
  // 要等 loadTree() 才装载。immediate 这次刷新可能跑在装载之前，
  // 那时建不了基线（见 useChangeSubmit.ensureBase 的硬前提）。
  // 若只观察 activeTreeId，装载完成就再没机会建基线，用户真实编辑会被算成 0 改动。
  [activeTreeId, () => treeListStore.activeMyRole, () => treeStore.loadedTreeId],
  () => {
    unpublished.value = false
    refreshAll()
  },
  { immediate: true },
)

async function handleSubmit() {
  try {
    await submitState.submit()
    submitDialogVisible.value = false
    ElMessage.success('已提交，等待审合')
  } catch (e) {
    ElMessage.error(e?.message ?? '提交失败')
  }
}

function handleMerged() {
  mergeDialogVisible.value = false
  refreshAll()
  ElMessage.success('已合并，可以提交')
}

async function handleReviewed({ unpublished: hasUnpublished } = {}) {
  unpublished.value = Boolean(hasUnpublished)
  await refreshAll()
  // 向上转发：本机树已被审合改动，Home 要重跑校验并刷新视图
  emit('reviewed')
}

async function publishNow() {
  const res = await props.publish?.(activeTreeId.value)
  if (res?.updatedAt) {
    unpublished.value = false
    ElMessage.success('已发布到云端')
    reviewStore.open(activeTreeId.value)
  }
}

defineExpose({ refreshAll, openReview: () => reviewStore.open(activeTreeId.value) })
</script>

<style scoped>
.change-status-bar {
  position: fixed;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 210;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-radius: 10px;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(200, 196, 188, 0.7);
  box-shadow: var(--gm-shadow-sm);
  font-size: 12px;
  color: var(--gm-text-primary);
  white-space: nowrap;
}

.csb-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

/* 色彩语义：新增绿 / 修改墨青 / 删除红 / 需处理橙 / 陈旧灰（§9.2） */
.csb--synced .csb-dot  { background: #9a958b; }
.csb--dirty .csb-dot   { background: #3f5c6e; }
.csb--warn .csb-dot    { background: #c0752e; }
.csb--pending .csb-dot { background: #4a7c57; }
.csb--muted .csb-dot   { background: #b3ada3; }
/* 等审合：改动已交出但未生效，用主色（与「待审合」同族），
   区别于灰点「与云端一致」，避免用户误以为已生效 */
.csb--submitted .csb-dot { background: #4a7c57; }

.csb--warn { border-color: rgba(192, 117, 46, 0.45); }
.csb--pending { border-color: rgba(74, 124, 87, 0.4); }
.csb--submitted { border-color: rgba(74, 124, 87, 0.4); }

.csb-label {
  font-size: 12px;
  color: var(--gm-text-primary);
}

.csb-btn {
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid rgba(63, 92, 110, 0.4);
  background: rgba(63, 92, 110, 0.06);
  color: #3f5c6e;
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: background 0.12s;
}
.csb-btn:hover:not(:disabled) { background: rgba(63, 92, 110, 0.14); }

.csb-btn--danger {
  border-color: rgba(166, 61, 50, 0.5);
  background: rgba(166, 61, 50, 0.08);
  color: #a63d32;
}
.csb-btn--danger:hover:not(:disabled) { background: rgba(166, 61, 50, 0.16); }

.csb-btn--disabled,
.csb-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.csb-hint {
  font-size: 11px;
  color: var(--gm-text-muted);
}
</style>
