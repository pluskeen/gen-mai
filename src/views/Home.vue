<template>
  <div class="canvas-page">
    <!-- 空状态水印 -->
    <LogoSvg class="canvas-watermark" v-if="treeStore.members.length === 0" />

    <!-- 族谱画布 -->
    <FamilyTree
      ref="familyTreeRef"
      :members="treeStore.members"
      :relationships="treeStore.relationships"
      :current-member="treeStore.currentMember"
      :select-mode="selectMode"
      :selected-ids="selectedIds"
      :layout-mode="layoutStore.layoutMode"
      :edge-style="edgeStore.edgeStyle"
      :kinship-mode="treeStore.kinshipMode"
      @member-click="handleMemberClick"
      @edit-member="openEditDialog"
      @delete-member="handleDeleteMember"
      @quick-add="handleFamilyTreeQuickAdd"
      @toggle-select="toggleSelectId"
      @spouse-member-manage="openSpouseMemberDialog"
    />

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

    <!-- 底部操作栏：隐私政策、意见反馈 -->
    <BottomActions />

    <!-- 搜索面板：按姓名查找成员，定位到画布节点 -->
    <CornerPanel
      :members="treeStore.members"
      :relationships="treeStore.relationships"
      :base-member="treeStore.currentMember"
      @found="m => treeStore.setCurrentMember(m)"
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

    <!-- 操作历史抽屉 -->
    <HistoryPanel v-model="showHistory" @restored="handleHistoryRestored" />

    <!-- 示例生成对话框 -->
    <SampleDialog v-model="sampleDialogVisible" @generated="handleSampleGenerated" />

    <!-- 添加成员弹框 -->
    <AddMemberDialog v-model="addMemberDialogVisible" />

    <!-- 快速添加（子女/父母/配偶）弹框 -->
    <QuickAddDialog
      v-model="quickAddDialogVisible"
      :anchor-member="quickAddAnchorMember"
      :initial-mode="quickAddMode"
    />

    <!-- 修改资料弹框 -->
    <MemberEditDialog v-model="editDialogVisible" :member="editingMember" />

    <!-- 子女归属弹框 -->
    <SpouseMemberDialog v-model="spouseMemberDialogVisible" :member="spouseMember" />

    <!-- 称呼查询抽屉 -->
    <KinshipReview v-model="showKinshipReview" />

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
  </div>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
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
import FamilyTree from '../components/FamilyTree.vue'
import BottomActions from '../components/panels/BottomActions.vue'
import CornerPanel from '../components/panels/CornerPanel.vue'
import HistoryPanel from '../components/panels/HistoryPanel.vue'
import KinshipReview from '../components/panels/KinshipReview.vue'
import SideActions from '../components/panels/SideActions.vue'
import StatsPanel from '../components/panels/StatsPanel.vue'
import { useCloudSync } from '../composables/useCloudSync'
import { useDataValidation } from '../composables/useDataValidation'
import { useSelectMode } from '../composables/useSelectMode'
import { exportPosterPng } from '../services/exportRenderService'
import { useAuthStore } from '../stores/authStore'
import { useEdgeStore } from '../stores/edgeStore'
import { useLayoutStore } from '../stores/layoutStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useTreeStore } from '../stores/treeStore'

const treeStore    = useTreeStore()
const treeListStore  = useTreeListStore()
const authStore      = useAuthStore()
const layoutStore    = useLayoutStore()
const edgeStore      = useEdgeStore()
const familyTreeRef  = ref(null)
const showHistory    = ref(false)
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
  // 迁移：若尚无任何族谱，将旧 persist key 数据迁移过来
  if (treeListStore.trees.length === 0) {
    const id = treeListStore.createTree('默认家谱')
    const oldRaw = localStorage.getItem('family')
    if (oldRaw) {
      try {
        const old = JSON.parse(oldRaw)
        treeStore.members.splice(0, treeStore.members.length, ...(old.members ?? []))
        treeStore.relationships.splice(0, treeStore.relationships.length, ...(old.relationships ?? []))
        treeStore.kinshipMode = old.kinshipMode ?? 'default'
        treeStore.saveTree(id)
        localStorage.removeItem('family')
      } catch { /* 迁移失败忽略 */ }
    }
    treeListStore.switchTree(id)
  }

  // 加载当前激活族谱
  if (treeListStore.activeTreeId) {
    treeStore.loadTree(treeListStore.activeTreeId)
    runFullValidation()
  }

  // 初始化云端 Auth
  authStore.init()

  // fitView 居中
  if (treeStore.members.length > 0) focusFamilyTree()
})

// ── 首个成员添加后自动居中 ────────────────────────────────
watch(
  () => treeStore.members.length,
  (newLen, oldLen) => {
    if (oldLen === 0 && newLen === 1) focusFamilyTree()
  }
)

function handleTreeSwitch(id) {
  void id
}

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
const showKinshipReview      = ref(false)
const sampleDialogVisible    = ref(false)
const editingMember          = ref(null)
const spouseMember           = ref(null)

// 快速添加弹框状态
const quickAddDialogVisible  = ref(false)
const quickAddMode           = ref('child')
const quickAddAnchorMember   = ref(null)

function showAddMemberDialog() {
  addMemberDialogVisible.value = true
}

function openQuickAddDialog(member, mode = 'child') {
  quickAddAnchorMember.value  = member
  quickAddMode.value          = mode
  quickAddDialogVisible.value = true
}

function handleFamilyTreeQuickAdd(member) {
  openQuickAddDialog(member, 'child')
}

function handleSideQuickAdd() {
  if (treeStore.currentMember && !treeStore.currentMember.isSpouseMember) {
    openQuickAddDialog(treeStore.currentMember, 'child')
  }
}

function handleSideSpouseMemberManage() {
  if (treeStore.currentMember) openSpouseMemberDialog(treeStore.currentMember)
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

function findMemberByIssue(issue) {
  if (!issue) return null
  const id = issue.memberId
  if (id == null) return null
  return treeStore.memberMap.get(id) ?? treeStore.members.find(m => String(m.id) === String(id)) ?? null
}

function handleLocateIssue(issue) {
  const member = findMemberByIssue(issue)
  if (!member) {
    ElMessage.warning('该问题无法定位到有效成员')
    return
  }

  treeStore.setCurrentMember(member)
  nextTick(() => {
    setTimeout(() => familyTreeRef.value?.focusMember?.(member.id), 40)
  })
}

function handleEditIssueMember(issue) {
  const member = findMemberByIssue(issue)
  if (!member) {
    ElMessage.warning('该问题无法打开成员编辑')
    return
  }
  handleLocateIssue(issue)
  openEditDialog(member)
}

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
</style>
