<template>
  <div class="canvas-page" :class="{ 'is-focus-mode': focusMode }">
    <!-- 水印只在「有族谱但还没有成员」时出现；空状态卡片里另有小 logo，避免重复 -->
    <LogoSvg
      class="canvas-watermark"
      v-if="treeListStore.activeTreeId && treeStore.members.length === 0"
    />

    <div v-if="!treeListStore.activeTreeId" class="empty-tree-state">
      <div class="empty-tree-card">
        <LogoSvg class="empty-tree-logo" />
        <div class="empty-tree-content">
          <p class="empty-tree-desc">
            新建族谱开始记录，或导入已有的备份文件。接受协作邀请后，族谱也会出现在这里。
          </p>
          <div class="empty-tree-actions">
            <button class="empty-tree-btn empty-tree-btn--primary" @click="handleCreateTree">
              新建族谱
            </button>
            <button class="empty-tree-btn" @click="triggerImport">导入备份</button>
          </div>
        </div>
        <input
          ref="emptyImportInput"
          type="file"
          accept=".json"
          style="display: none"
          @change="handleEmptyImport"
        />
      </div>
    </div>

    <FamilyTree
      v-if="treeListStore.activeTreeId"
      ref="familyTreeRef"
      :members="treeStore.members"
      :relationships="treeStore.relationships"
      :current-member="treeStore.currentMember"
      :select-mode="selectMode && !focusMode && !canvasReadonly"
      :selected-ids="selectedIds"
      :layout-mode="viewSchemeStore.currentScheme.layoutMode"
      :edge-style="viewSchemeStore.currentScheme.edgeStyle"
      :density="viewSchemeStore.currentScheme.density"
      :edge-theme="viewSchemeStore.currentScheme.edgeTheme"
      :chrome="viewSchemeStore.currentScheme.chrome"
      :card-style="viewSchemeStore.currentScheme.cardStyle"
      :title-aliases="treeStore.titleAliases"
      :preview-marks="previewMarks"
      :readonly="canvasReadonly"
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
      :has-tree="Boolean(treeListStore.activeTreeId)"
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
      :readonly="canvasReadonly"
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
      @edit-issue-member="handleEditIssueMemberGuarded"
      @sync="handleManualSync"
      @tree-switch="handleTreeSwitch"
      @export-poster="handleExportPoster"
      :publish="publishTree"
      @reviewed="handleChangeReviewed"
      @previewed="handlePreviewChanged"
    />

    <BottomActions v-model:focus-mode="focusMode" />

    <HomeDialogs
      :readonly="canvasReadonly"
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
import { useTreeActions } from "../composables/useTreeActions";
import { exportPosterPng } from "../services/posterExportService";
import { endPreview } from "../services/previewGuard";
import { useChangeReviewStore } from "../stores/changeReviewStore";
import { useTreeListStore } from "../stores/treeListStore";
import { useTreeStore } from "../stores/treeStore";
import { useViewSchemeStore } from "../stores/viewSchemeStore";

const treeStore = useTreeStore();
const treeListStore = useTreeListStore();
const viewSchemeStore = useViewSchemeStore();
const changeReviewStore = useChangeReviewStore();
const familyTreeRef = ref(null);
const focusMode = ref(false);

/** §1.1 B：协作者未对齐云端时画布与侧栏只读；§8.3.1 预览中也只读 */
const canvasReadonly = computed(() =>
  changeReviewStore.isEditorCanvasReadonly(treeListStore.activeTreeId) ||
  Boolean(changeReviewStore.previewFor(treeListStore.activeTreeId)),
);

/** §8.3.1：预览标记，供画布用非正式样式区分 */
const previewMarks = computed(() =>
  changeReviewStore.previewFor(treeListStore.activeTreeId)?.marks ?? null,
);

const treeZoom = computed(() => {
  const zoom = familyTreeRef.value?.currentZoom;
  return zoom?.value ?? zoom ?? 1;
});

function focusFamilyTree() {
  nextTick(() => setTimeout(() => familyTreeRef.value?.fitView(), 100));
}

const { selectMode, selectedIds, enterSelectMode, exitSelectMode, toggleSelectId } =
  useSelectMode();

watch(canvasReadonly, (ro) => {
  if (ro && selectMode.value) exitSelectMode();
});

// reactive 包裹以便模板里自动解包内部 ref，支持 v-model
const dialogs = reactive(
  useHomeDialogs(treeStore, {
    onAfterSample: () => setTimeout(() => familyTreeRef.value?.fitView(), 300),
  }),
);

const { validationResult, runFullValidation } = useDataValidation(treeStore, {
  getMarriagePolicy: () => treeListStore.activeMarriagePolicy,
});
const { handleManualSync, publishTree } = useCloudSync({ onTreeChanged: focusFamilyTree });
const { promptCreateTree, importFromFile } = useTreeActions();
const { handleLocateIssue, handleEditIssueMember } = useIssueNavigation({
  treeStore,
  familyTreeRef,
  openEditDialog: dialogs.openEditDialog,
});

function handleEditIssueMemberGuarded(payload) {
  if (canvasReadonly.value) {
    ElMessage.warning('云端已更新，请先合并后再编辑')
    return
  }
  handleEditIssueMember(payload)
}

onMounted(async () => {
  // 不再自动创建「默认家谱」：空列表就是空状态，由用户显式点击「新建族谱」。
  // 隐式建树在协作场景下会凭空造树（协作者被移除后进 /app 即复现），
  // 且「列表为空」的成因太多（新访客 / 退出登录 / 被移除 / 云同步未完成），
  // 用任何条件去猜都会漏，统一交给用户动作。
  if (treeListStore.activeTreeId) {
    treeStore.loadTree(treeListStore.activeTreeId);
    runFullValidation();
  }
  if (treeStore.members.length > 0) focusFamilyTree();
  window.addEventListener("keydown", onGlobalKeydown);
});

// ── 空状态引导：新建 / 导入 ─────────────────────────────────
const emptyImportInput = ref(null);

async function handleCreateTree() {
  const id = await promptCreateTree();
  if (!id) return;
  treeStore.loadTree(id);
  runFullValidation();
  focusFamilyTree();
}

function triggerImport() {
  emptyImportInput.value?.click();
}

async function handleEmptyImport(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  e.target.value = "";
  const ids = await importFromFile(file);
  const id = ids?.[0];
  if (!id) return;
  treeListStore.switchTree(id);
  treeStore.loadTree(id);
  runFullValidation();
  focusFamilyTree();
}

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onGlobalKeydown);
  // 离开编辑页必须还原预览：快照只在本页内存里，不还原会把临时图留在 state 里
  if (changeReviewStore.previewTreeId) {
    const snapshot = changeReviewStore.previewSnapshot;
    if (snapshot) {
      treeStore.members = snapshot.members;
      treeStore.relationships = snapshot.relationships;
      treeStore.titleAliases = { ...snapshot.titleAliases };
    }
    endPreview(changeReviewStore.previewTreeId);
    changeReviewStore.clearPreview();
  }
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
  // id 为 null 表示删到了零棵：此时画布切到空状态引导页，
  // 不再对旧数据跑校验（否则会对着已清空的画布报遗留问题）。
  if (!id) {
    validationResult.value = { errors: [], warnings: [] };
    return;
  }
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

/** 审合后又改了本机树：重新跑校验并回到全图 */
function handleChangeReviewed() {
  runFullValidation();
  focusFamilyTree();
}

/** 预览进入 / 退出会临时改画布：只在需要时重排视口，不改变正式数据 */
function handlePreviewChanged() {
  focusFamilyTree();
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
  letter-spacing: 0.02em;
  user-select: none;
}

/* 不做弹框外观：直接置于画布上，无背景/边框/阴影/圆角 */
/* logo 在左，文案+按钮成组在右 */
.empty-tree-card {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 18px;
  width: calc(100% - 48px);
  max-width: 460px;
  box-sizing: border-box;
  text-align: left;
}

.empty-tree-logo {
  flex: 0 0 auto;
  width: 75px;
  height: 75px;
  color: rgba(40, 60, 90, 0.16);
}

.empty-tree-content {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.empty-tree-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--gm-ink-muted);
}

.empty-tree-actions {
  display: flex;
  gap: 8px;
}

.empty-tree-btn {
  padding: 8px 16px;
  font-family: inherit;
  font-size: 13px;
  color: var(--gm-ink);
  background: transparent;
  border: 1px solid rgba(200, 196, 188, 0.8);
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s;
}

.empty-tree-btn:hover {
  background: rgba(200, 196, 188, 0.18);
}

.empty-tree-btn--primary {
  color: #fff;
  background: #4a7c57;
  border-color: #4a7c57;
}

.empty-tree-btn--primary:hover {
  background: #3d6849;
  border-color: #3d6849;
}

.canvas-page.is-focus-mode :deep(.bottom-actions) {
  z-index: 300;
}
</style>
