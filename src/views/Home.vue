<template>
  <div class="canvas-page" :class="{ 'is-focus-mode': focusMode }">
    <!-- 空状态水印 -->
    <LogoSvg class="canvas-watermark" v-if="treeStore.members.length === 0" />

    <!-- 族谱画布 -->
    <FamilyTree
      ref="familyTreeRef"
      :members="treeStore.members"
      :relationships="treeStore.relationships"
      :current-member="treeStore.currentMember"
      :select-mode="selectMode && !focusMode"
      :selected-ids="selectedIds"
      :layout-mode="viewSchemeStore.currentScheme.layoutMode"
      :edge-style="viewSchemeStore.currentScheme.edgeStyle"
      :density="viewSchemeStore.currentScheme.density"
      :edge-theme="viewSchemeStore.currentScheme.edgeTheme"
      :chrome="viewSchemeStore.currentScheme.chrome"
      :kinship-mode="treeStore.kinshipMode"
      @member-click="handleMemberClick"
      @edit-member="openEditDialog"
      @delete-member="handleDeleteMember"
      @quick-add="handleFamilyTreeQuickAdd"
      @manage-relation="openRelationManager"
      @toggle-select="toggleSelectId"
      @spouse-member-manage="openSpouseMemberDialog"
    />

    <template v-if="!focusMode">
      <!-- 浮动面板组件 -->
      <ZoomControls
        :scale="treeZoom"
        @zoom-in="familyTreeRef?.zoomIn()"
        @zoom-out="familyTreeRef?.zoomOut()"
        @reset-view="familyTreeRef?.resetView()"
        @fit-view="familyTreeRef?.fitView()"
      />

      <StatsPanel
        :members="treeStore.members"
        :relationships="treeStore.relationships"
      />

      <!-- 搜索面板：按姓名查找成员，定位到画布节点 -->
      <CornerPanel
        :members="treeStore.members"
        :relationships="treeStore.relationships"
        :base-member="treeStore.currentMember"
        @found="handleSearchFound"
        @clear="treeStore.setCurrentMember(null)"
      />

      <!-- 布局切换面板：独立于族谱切换组件，放在搜索面板下方 -->
      <LayoutModeSwitcher />

      <!-- 侧边操作栏：新建成员、加载示例、清空、称呼总览、历史记录 -->
      <SideActions
        :is-empty="!treeStore.members.length"
        :current-member="treeStore.currentMember"
        :current-has-children="treeStore.currentMemberHasChildren"
        :select-mode="selectMode"
        :selected-count="selectedIds.size"
        :has-member="treeStore.members.length > 0"
        @add-member="showAddMemberDialog"
        @add-sample="sampleDialogVisible = true"
        @clear-all="handleClearAll"
        @kinship-review="showKinshipReview = true"
        @history="showHistory = true"
        @enter-select-mode="enterSelectMode"
        @exit-select-mode="exitSelectMode"
        @confirm-delete="handleBatchDelete"
        @quick-add="handleSideQuickAdd"
        @spouse-member-manage="handleSideSpouseMemberManage"
      />

      <!-- 全局称呼模式选择（底部居中，有选中成员时出现） -->
      <KinshipModeSelector />

      <!-- 数据健康中心入口（顶部居中，图谱为空或存在问题时才显示） -->
      <DataValidationBadge
        :errors="validationResult.errors"
        :warnings="validationResult.warnings"
        :is-empty="treeStore.members.length === 0"
        @refresh="runFullValidation"
        @locate-member="handleLocateIssue"
        @edit-member="handleEditIssueMember"
      />

      <!-- 左上角操作栏：登录/云同步 + 族谱切换 -->
      <div class="top-left-bar">
        <AuthPanel @sync="handleManualSync" />
        <TreeSwitcher @switch="handleTreeSwitch" @export-poster="handleExportPoster" />
      </div>
    </template>

    <!-- 右下角：专注看图 +（非专注时）隐私 / 反馈 -->
    <BottomActions v-model:focus-mode="focusMode" />

    <!-- 对话框仍挂载，专注模式下不主动打开入口 -->
    <HistoryPanel v-model="showHistory" @restored="handleHistoryRestored" />
    <SampleDialog v-model="sampleDialogVisible" @generated="handleSampleGenerated" />
    <AddMemberDialog v-model="addMemberDialogVisible" />
    <QuickAddDialog
      v-model="quickAddDialogVisible"
      :anchor-member="quickAddAnchorMember"
      :initial-mode="quickAddMode"
    />
    <MemberEditDialog v-model="editDialogVisible" :member="editingMember" />
    <SpouseMemberDialog v-model="spouseMemberDialogVisible" :member="spouseMember" />
    <RelationshipManager v-model="relationManagerVisible" :member="relationMember" />
    <KinshipReview v-model="showKinshipReview" />
  </div>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import LogoSvg from '../assets/logo.svg?component'
import AuthPanel from '../components/AuthPanel.vue'
import KinshipModeSelector from '../components/controls/KinshipModeSelector.vue'
import LayoutModeSwitcher from '../components/controls/LayoutModeSwitcher.vue'
import TreeSwitcher from '../components/controls/TreeSwitcher.vue'
import ZoomControls from '../components/controls/ZoomControls.vue'
import DataValidationBadge from '../components/DataValidationBadge.vue'
import AddMemberDialog from '../components/dialogs/AddMemberDialog.vue'
import MemberEditDialog from '../components/dialogs/MemberEditDialog.vue'
import QuickAddDialog from '../components/dialogs/QuickAddDialog.vue'
import SampleDialog from '../components/dialogs/SampleDialog.vue'
import SpouseMemberDialog from '../components/dialogs/SpouseMemberDialog.vue'
import RelationshipManager from '../components/RelationshipManager.vue'
import FamilyTree from '../components/FamilyTree.vue'
import BottomActions from '../components/panels/BottomActions.vue'
import CornerPanel from '../components/panels/CornerPanel.vue'
import HistoryPanel from '../components/panels/HistoryPanel.vue'
import KinshipReview from '../components/panels/KinshipReview.vue'
import SideActions from '../components/panels/SideActions.vue'
import StatsPanel from '../components/panels/StatsPanel.vue'
import { useCloudSync } from '../composables/useCloudSync'
import { useDataValidation } from '../composables/useDataValidation'
import { useIssueNavigation } from '../composables/useIssueNavigation'
import { useQuickAdd } from '../composables/useQuickAdd'
import { useSelectMode } from '../composables/useSelectMode'
import { exportPosterPng } from '../services/exportRenderService'
import { migrateLegacyFamilyData } from '../services/legacyMigration'
import { useAuthStore } from '../stores/authStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useTreeStore } from '../stores/treeStore'
import { useViewSchemeStore } from '../stores/viewSchemeStore'

const treeStore    = useTreeStore()
const treeListStore  = useTreeListStore()
const authStore      = useAuthStore()
const viewSchemeStore = useViewSchemeStore()
const familyTreeRef  = ref(null)
const showHistory    = ref(false)
/** 专注看图：隐藏浮动控件，只留画布与右下角退出按钮 */
const focusMode      = ref(false)
// currentZoom 通过 defineExpose 暴露：Vue 组件代理会自动解包 ref，
// 所以 familyTreeRef.value.currentZoom 可能是数字也可能是 ref，需兼容两种情况
const treeZoom = computed(() => {
  const zoom = familyTreeRef.value?.currentZoom
  return zoom?.value ?? zoom ?? 1
})

function focusFamilyTree() {
  nextTick(() => setTimeout(() => familyTreeRef.value?.fitView(), 100))
}

// ── 批量删除 ──────────────────────────────────────────────
const { selectMode, selectedIds, enterSelectMode, exitSelectMode, toggleSelectId } = useSelectMode()

async function handleBatchDelete() {
  const ids = [...selectedIds.value]
  const names = ids.map(id => treeStore.memberMap.get(id)?.name).filter(Boolean).join('、')
  try {
    await ElMessageBox.confirm(
      `确定删除已选的 ${ids.length} 位成员吗？\n（${names}）\n相关关系数据也将一并删除。`,
      '批量删除',
      { confirmButtonText: '确认删除', cancelButtonText: '取消', type: 'warning', confirmButtonClass: 'el-button--danger' }
    )
    ids.forEach(id => treeStore.deleteMember(id))
    ElMessage.success(`已删除 ${ids.length} 位成员`)
    exitSelectMode()
  } catch { /* 用户取消 */ }
}

// ── 数据规范校验 ──────────────────────────────────────────
const { validationResult, runFullValidation } = useDataValidation(treeStore)

// ── 云同步编排 ────────────────────────────────────────────
const { handleManualSync } = useCloudSync({ onTreeChanged: focusFamilyTree })

// ── 初始化：迁移旧数据 + 加载当前族谱 ────────────────────
onMounted(async () => {
  migrateLegacyFamilyData(treeStore, treeListStore)

  // 加载当前激活族谱
  if (treeListStore.activeTreeId) {
    treeStore.loadTree(treeListStore.activeTreeId)
    runFullValidation()
  }

  // 初始化云端 Auth
  authStore.init()

  // fitView 居中
  if (treeStore.members.length > 0) focusFamilyTree()

  window.addEventListener('keydown', onGlobalKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
})

// ── 首个成员添加后自动居中 ────────────────────────────────
watch(
  () => treeStore.members.length,
  (newLen, oldLen) => {
    if (oldLen === 0 && newLen === 1) focusFamilyTree()
  }
)

function handleTreeSwitch(id) {
  // useCloudSync 已在 activeTreeId 变化时 loadTree + fitView；这里补校验即可
  void id
  runFullValidation()
}

function handleSearchFound(member) {
  treeStore.setCurrentMember(member)
  nextTick(() => {
    setTimeout(() => familyTreeRef.value?.focusMember?.(member.id), 40)
  })
}

function onGlobalKeydown(e) {
  if (e.key !== 'Escape') return
  if (focusMode.value) {
    focusMode.value = false
    return
  }
  if (selectMode.value) exitSelectMode()
}

watch(focusMode, (on) => {
  if (!on) return
  if (selectMode.value) exitSelectMode()
  ElMessage.info({ message: '已进入专注模式，按 Esc 或点右下角按钮退出', duration: 2200 })
})

const POSTER_SCALE_MAP = { '1x': 1, '2x': 2, '3x': 3 }

async function handleExportPoster({ resolution, hideAvatars, done }) {
  const target = familyTreeRef.value?.getExportTarget?.()
  if (!target?.el) {
    ElMessage.error('导出失败：未找到族谱画布')
    done?.()
    return
  }
  try {
    await exportPosterPng({
      targetEl: target.el,
      width: target.width,
      height: target.height,
      scale: POSTER_SCALE_MAP[resolution] ?? 1,
      treeName: treeListStore.activeTree?.name,
      memberCount: treeStore.members.length,
      generatedAt: new Date(),
      hideAvatars,
    })
    ElMessage.success('海报已导出')
  } catch (err) {
    console.error(err)
    ElMessage.error('导出失败，请重试')
  } finally {
    done?.()
  }
}

function handleHistoryRestored() {
  const treeId = treeListStore.activeTreeId
  if (treeId) treeStore.saveTree(treeId)
}

// UI 状态
const addMemberDialogVisible = ref(false)
const editDialogVisible      = ref(false)
const spouseMemberDialogVisible = ref(false)
const relationManagerVisible = ref(false)
const showKinshipReview      = ref(false)
const sampleDialogVisible    = ref(false)
const editingMember          = ref(null)
const spouseMember           = ref(null)
const relationMember         = ref(null)

// 快速添加弹框状态
const {
  quickAddDialogVisible,
  quickAddMode,
  quickAddAnchorMember,
  handleFamilyTreeQuickAdd,
  handleSideQuickAdd,
} = useQuickAdd(treeStore)

function showAddMemberDialog() {
  addMemberDialogVisible.value = true
}

function handleSideSpouseMemberManage() {
  if (treeStore.currentMember) openSpouseMemberDialog(treeStore.currentMember)
}

function openRelationManager(member) {
  relationMember.value = member
  relationManagerVisible.value = true
}

async function handleSampleGenerated({ members, rels }) {
  await treeStore.bulkImport(members, rels, `生成示例族谱：${members.length}位成员，${rels.length}条关系`)
  ElMessage.success(`已生成 ${members.length} 位成员`)
  setTimeout(() => familyTreeRef.value?.fitView(), 300)
}

async function handleClearAll() {
  try {
    await ElMessageBox.confirm(
      '此操作将清除全部成员与关系数据，且无法恢复，是否确认？',
      '清除图谱',
      { confirmButtonText: '确认清除', cancelButtonText: '取消', type: 'warning', confirmButtonClass: 'el-button--danger' }
    )
    await treeStore.clearAll()
    ElMessage.success('图谱已清除')
  } catch { /* 用户取消 */ }
}

function handleMemberClick(member) {
  treeStore.setCurrentMember(member)
}

function openEditDialog(member) {
  editingMember.value = member
  editDialogVisible.value = true
}

const { handleLocateIssue, handleEditIssueMember } = useIssueNavigation({
  treeStore,
  familyTreeRef,
  openEditDialog,
})

function openSpouseMemberDialog(member) {
  spouseMember.value = member
  spouseMemberDialogVisible.value = true
}

async function handleDeleteMember(member) {
  try {
    await ElMessageBox.confirm(
      `确定要删除「${member.name}」吗？相关关系数据也将一并删除。`,
      '删除成员',
      { confirmButtonText: '确认删除', cancelButtonText: '取消', type: 'warning', confirmButtonClass: 'el-button--danger' }
    )
    treeStore.deleteMember(member.id)
    ElMessage.success('已删除')
  } catch { /* 用户取消 */ }
}
</script>

<style scoped>
.canvas-page {
  position: relative;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background-color: var(--gm-canvas);
  background-image:
    radial-gradient(ellipse 120% 80% at 50% 0%, rgba(255, 250, 240, 0.45), transparent 55%),
    radial-gradient(ellipse 90% 70% at 80% 100%, rgba(160, 140, 110, 0.08), transparent 50%),
    url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E");
}

.top-left-bar {
  position: fixed;
  top: 20px;
  left: 20px;
  z-index: 200;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.canvas-watermark {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 200px;
  height: 200px;
  color: rgba(40, 60, 90, 0.07);
  pointer-events: none;
  user-select: none;
  z-index: 0;
}

/* 专注模式：画布铺满，右下角仅保留退出按钮 */
.canvas-page.is-focus-mode :deep(.bottom-actions) {
  z-index: 300;
}
</style>
