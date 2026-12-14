<template>
  <div class="canvas-page" :class="{ 'is-focus-mode': focusMode }">
    <LogoSvg class="canvas-watermark" v-if="treeStore.members.length === 0" />

    <div v-if="!treeListStore.activeTreeId" class="empty-tree-state">
      暂无族谱，请新建或接受邀请
    </div>

    <FamilyTree
      v-if="treeListStore.activeTreeId"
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
      :card-style="viewSchemeStore.currentScheme.cardStyle"
      :title-aliases="treeStore.titleAliases"
      show-sensitive-tags
      @member-click="handleMemberClick"
      @edit-member="dialogs.openEditDialog"
      @delete-member="dialogs.handleDeleteMember"
      @quick-add="dialogs.handleFamilyTreeQuickAdd"
      @manage-marriage="dialogs.openMarriageManager"
      @toggle-select="toggleSelectId"
      @spouse-member-manage="dialogs.openSpouseMemberDialog"
    />

    <HomeChrome
      v-if="!focusMode"
      :scale="treeZoom"
      :members="treeStore.members"
      :relationships="treeStore.relationships"
      :base-member="treeStore.currentMember"
      :is-empty="!treeStore.members.length"
      :current-has-children="treeStore.currentMemberHasChildren"
      :select-mode="selectMode"
      :selected-count="selectedIds.size"
      :has-member="treeStore.members.length > 0"
      :errors="validationResult.errors"
      :warnings="validationResult.warnings"
      @zoom-in="familyTreeRef?.zoomIn()"
      @zoom-out="familyTreeRef?.zoomOut()"
      @reset-view="familyTreeRef?.resetView()"
      @fit-view="familyTreeRef?.fitView()"
      @search-found="handleSearchFound"
      @search-clear="treeStore.setCurrentMember(null)"
      @add-member="dialogs.showAddMemberDialog"
      @add-sample="dialogs.sampleDialogVisible = true"
      @clear-all="dialogs.handleClearAll"
      @kinship-review="dialogs.showKinshipReview = true"
      @history="dialogs.showHistory = true"
      @enter-select-mode="enterSelectMode"
      @exit-select-mode="exitSelectMode"
      @confirm-delete="handleBatchDelete"
      @quick-add="dialogs.handleSideQuickAdd"
      @spouse-member-manage="dialogs.handleSideSpouseMemberManage"
      @validation-refresh="runFullValidation"
      @locate-member="handleLocateIssue"
      @edit-issue-member="handleEditIssueMember"
      @sync="handleManualSync"
      @tree-switch="handleTreeSwitch"
      @export-poster="handleExportPoster"
    />

    <BottomActions v-model:focus-mode="focusMode" />

    <HomeDialogs
      v-model:show-history="dialogs.showHistory"
      v-model:sample-dialog-visible="dialogs.sampleDialogVisible"
      v-model:add-member-dialog-visible="dialogs.addMemberDialogVisible"
      v-model:quick-add-dialog-visible="dialogs.quickAddDialogVisible"
      v-model:edit-dialog-visible="dialogs.editDialogVisible"
      v-model:spouse-member-dialog-visible="dialogs.spouseMemberDialogVisible"
      v-model:marriage-manager-visible="dialogs.marriageManagerVisible"
      v-model:show-kinship-review="dialogs.showKinshipReview"
      :quick-add-anchor-member="dialogs.quickAddAnchorMember"
      :quick-add-mode="dialogs.quickAddMode"
      v-model:add-child-dialog-visible="dialogs.addChildDialogVisible"
      :add-child-anchor-member="dialogs.addChildAnchorMember"
      :add-child-preset-other-parent="dialogs.addChildPresetOtherParent"
      @add-child="({ member, otherParentId }) => dialogs.openChildOfUnion(member, otherParentId)"
      :editing-member="dialogs.editingMember"
      :spouse-member="dialogs.spouseMember"
      :marriage-member="dialogs.marriageMember"
      @history-restored="handleHistoryRestored"
      @sample-generated="dialogs.handleSampleGenerated"
    />
  </div>
</template>

<script setup>
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import LogoSvg from "../assets/logo.svg?component";
import FamilyTree from "../components/FamilyTree.vue";
import HomeChrome from "../components/home/HomeChrome.vue";
import HomeDialogs from "../components/home/HomeDialogs.vue";
import BottomActions from "../components/panels/BottomActions.vue";
import { useCloudSync } from "../composables/useCloudSync";
import { useDataValidation } from "../composables/useDataValidation";
import { parentlessWarning, useHomeDialogs } from "../composables/useHomeDialogs";
import { useIssueNavigation } from "../composables/useIssueNavigation";
import { useSelectMode } from "../composables/useSelectMode";
import { exportPosterPng } from "../services/posterExportService";
import { useTreeListStore } from "../stores/treeListStore";
import { useTreeStore } from "../stores/treeStore";
import { useViewSchemeStore } from "../stores/viewSchemeStore";

const treeStore = useTreeStore();
const treeListStore = useTreeListStore();
const viewSchemeStore = useViewSchemeStore();
const familyTreeRef = ref(null);
const focusMode = ref(false);

const treeZoom = computed(() => {
  const zoom = familyTreeRef.value?.currentZoom;
  return zoom?.value ?? zoom ?? 1;
});

function focusFamilyTree() {
  nextTick(() => setTimeout(() => familyTreeRef.value?.fitView(), 100));
}

const { selectMode, selectedIds, enterSelectMode, exitSelectMode, toggleSelectId } =
  useSelectMode();

// reactive 包裹以便模板里自动解包内部 ref，支持 v-model
const dialogs = reactive(
  useHomeDialogs(treeStore, {
    onAfterSample: () => setTimeout(() => familyTreeRef.value?.fitView(), 300),
  }),
);

const { validationResult, runFullValidation } = useDataValidation(treeStore, {
  getMarriagePolicy: () => treeListStore.activeMarriagePolicy,
});
const { handleManualSync } = useCloudSync({ onTreeChanged: focusFamilyTree });
const { handleLocateIssue, handleEditIssueMember } = useIssueNavigation({
  treeStore,
  familyTreeRef,
  openEditDialog: dialogs.openEditDialog,
});

onMounted(async () => {
  // 列表空时建默认家谱（未登录 / 自有空账号仍需要）；accept 后会有共享树，不会误建
  if (treeListStore.trees.length === 0) {
    treeListStore.switchTree(treeListStore.createTree("默认家谱"));
  }
  if (treeListStore.activeTreeId) {
    treeStore.loadTree(treeListStore.activeTreeId);
    runFullValidation();
  }
  if (treeStore.members.length > 0) focusFamilyTree();
  window.addEventListener("keydown", onGlobalKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onGlobalKeydown);
});

watch(
  () => treeStore.members.length,
  (newLen, oldLen) => {
    if (oldLen === 0 && newLen === 1) focusFamilyTree();
  },
);

watch(focusMode, (on) => {
  if (!on) return;
  if (selectMode.value) exitSelectMode();
  ElMessage.info({
    message: "已进入专注模式，按 Esc 或点右下角按钮退出",
    duration: 2200,
  });
});

function onGlobalKeydown(e) {
  if (e.key !== "Escape") return;
  if (focusMode.value) {
    focusMode.value = false;
    return;
  }
  if (selectMode.value) exitSelectMode();
}

function handleTreeSwitch(id) {
  void id;
  runFullValidation();
}

function handleSearchFound(member) {
  treeStore.setCurrentMember(member);
  nextTick(() => {
    setTimeout(() => familyTreeRef.value?.focusMember?.(member.id), 40);
  });
}

function handleMemberClick(member) {
  treeStore.setCurrentMember(member);
}

function handleHistoryRestored() {
  const treeId = treeListStore.activeTreeId;
  if (treeId) treeStore.saveTree(treeId);
}

async function handleBatchDelete() {
  const ids = [...selectedIds.value];
  const names = ids
    .map((id) => treeStore.memberMap.get(id)?.name)
    .filter(Boolean)
    .join("、");
  try {
    await ElMessageBox.confirm(
      `确定删除已选的 ${ids.length} 位成员吗？\n（${names}）\n相关关系数据也将一并删除。${parentlessWarning(treeStore, ids)}`,
      "批量删除",
      {
        confirmButtonText: "确认删除",
        cancelButtonText: "取消",
        type: "warning",
        confirmButtonClass: "el-button--danger",
      },
    );
    ids.forEach((id) => treeStore.deleteMember(id));
    ElMessage.success(`已删除 ${ids.length} 位成员`);
    exitSelectMode();
  } catch {
    /* 用户取消 */
  }
}

const POSTER_SCALE_MAP = { "1x": 1, "2x": 2, "3x": 3 };

async function handleExportPoster({ resolution, hideAvatars, includeSensitiveTags, done }) {
  if (!treeStore.members.length) {
    ElMessage.warning("族谱为空，无法导出海报");
    done?.();
    return;
  }
  const target = familyTreeRef.value?.getExportTarget?.();
  if (!target?.el) {
    ElMessage.error("导出失败：未找到族谱画布");
    done?.();
    return;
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
      includeSensitiveTags,
    });
    ElMessage.success("海报已导出");
  } catch (err) {
    console.error(err);
    ElMessage.error("导出失败，请重试");
  } finally {
    done?.();
  }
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

.empty-tree-state {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1;
  color: var(--gm-ink-muted);
  font-size: 15px;
  letter-spacing: 0.02em;
  pointer-events: none;
  user-select: none;
}

.canvas-page.is-focus-mode :deep(.bottom-actions) {
  z-index: 300;
}
</style>
