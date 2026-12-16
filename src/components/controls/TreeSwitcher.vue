<template>
  <div class="tree-switcher" ref="wrapRef">
    <div class="switcher-row">
      <!-- 触发按钮 -->
      <button class="switcher-trigger" @click="togglePanel">
        <span class="tree-icon" aria-hidden="true">
          <!-- 线装家谱封面：宣纸封皮 + 左侧线装订 + 竖题「谱」 -->
          <svg
            class="tree-icon-svg"
            viewBox="0 0 18 20"
            width="15"
            height="17"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <rect x="2.2" y="1.2" width="13.6" height="17.6" rx="1.1" fill="#e8dcc8" stroke="#8a6a45" stroke-width="1" />
            <rect x="4.6" y="2.6" width="9" height="14.8" rx="0.6" fill="#f4ebe0" stroke="#b08958" stroke-width="0.7" />
            <path d="M2.2 3.2h2.2M2.2 6.4h2.2M2.2 9.6h2.2M2.2 12.8h2.2M2.2 16h2.2" stroke="#7a5530" stroke-width="0.9" stroke-linecap="round" />
            <text
              x="9.1"
              y="12.2"
              text-anchor="middle"
              font-family="Noto Serif SC, Songti SC, serif"
              font-size="7.2"
              font-weight="700"
              fill="#a63d32"
            >谱</text>
          </svg>
        </span>
        <span class="tree-name">{{ activeTreeName }}</span>
        <span class="arrow" :class="{ open: panelOpen }">▾</span>
      </button>

      <!-- 协作中：族谱名旁药丸；拥有者显示已加入人数 -->
      <button
        v-if="showCollabPill"
        type="button"
        class="collab-pill"
        :disabled="!authStore.isLoggedIn"
        :title="authStore.isLoggedIn ? '协作与分享' : '登录后可协作与分享'"
        @click="openShareCollabForActive"
      >
        <el-icon class="collab-pill-icon"><Connection /></el-icon>
        <span v-if="showCollabCount" class="collab-pill-count">{{ collabCount }}</span>
      </button>
    </div>

    <!-- 下拉面板 -->
    <Transition name="panel">
      <div class="switcher-panel" v-if="panelOpen">
        <div class="panel-label">切换族谱</div>
        <div class="tree-list">
          <template v-if="ownedTrees.length">
            <div class="group-label">我的</div>
            <div
              v-for="tree in ownedTrees"
              :key="tree.id"
              class="tree-item"
              :class="{ active: tree.id === activeTreeId }"
            >
              <span
                class="item-name"
                @click="handleSwitch(tree.id)"
                :title="tree.name"
              >
                {{ tree.name }}
              </span>
              <div class="item-actions">
                <button
                  class="act-btn"
                  :disabled="!authStore.isLoggedIn"
                  :title="authStore.isLoggedIn ? '协作与分享' : '登录后可协作与分享'"
                  @click.stop="openShareCollabDialog(tree.id, tree.name)"
                >
                  <el-icon><Connection /></el-icon>
                </button>
                <button
                  class="act-btn"
                  title="导出（数据备份 / 海报）"
                  @click.stop="openExportDialog(tree.id, tree.name)"
                >
                  <el-icon><Download /></el-icon>
                </button>
                <button
                  class="act-btn"
                  title="编辑族谱"
                  @click.stop="openSettingsDialog(tree)"
                >
                  <el-icon><EditPen /></el-icon>
                </button>
                <button
                  class="act-btn del-btn"
                  title="删除"
                  @click.stop="handleDelete(tree.id, tree.name)"
                >
                  <el-icon><Delete /></el-icon>
                </button>
              </div>
            </div>
          </template>

          <template v-if="sharedTrees.length">
            <div class="group-label">共享给我</div>
            <div
              v-for="tree in sharedTrees"
              :key="tree.id"
              class="tree-item"
              :class="{ active: tree.id === activeTreeId }"
            >
              <span
                class="item-name"
                @click="handleSwitch(tree.id)"
                :title="tree.name"
              >
                {{ tree.name }}
              </span>
              <span
                v-if="tree.myRole === 'editor'"
                class="role-badge editor"
                title="协作中，可编辑"
              >
                协作
              </span>
              <div class="item-actions">
                <button
                  class="act-btn"
                  title="我的提交"
                  @click.stop="openSubmitHistory(tree.id)"
                >
                  <el-icon><Tickets /></el-icon>
                </button>
                <button
                  class="act-btn"
                  title="导出（数据备份 / 海报）"
                  @click.stop="openExportDialog(tree.id, tree.name)"
                >
                  <el-icon><Download /></el-icon>
                </button>
                <button
                  class="act-btn del-btn"
                  title="离开协作"
                  @click.stop="handleLeave(tree)"
                >
                  <el-icon><Right /></el-icon>
                </button>
              </div>
            </div>
          </template>
        </div>

        <div class="panel-divider"></div>
        <div class="panel-footer">
          <button class="new-tree-btn" @click="handleCreate">
            ＋ 新建族谱
          </button>
          <label class="import-btn" title="导入族谱">
            ↑ 导入
            <input
              ref="importInputRef"
              type="file"
              accept=".json"
              style="display: none"
              @change="handleImport"
            />
          </label>
        </div>
      </div>
    </Transition>
  </div>

  <!-- 导出对话框（数据备份 / 海报） -->
  <TreeExportDialog
    v-model="exportDialogVisible"
    :tree-name="exportingTreeName"
    :is-empty="exportingIsEmpty"
    :can-export-poster="!exportingIsEmpty && exportingTreeId === activeTreeId"
    @confirm="handleExportConfirm"
  />
  <!-- 协作与分享（邀请协作 / 分享家谱） -->
  <ShareCollabDialog
    v-model="shareCollabVisible"
    :tree-id="shareCollabTreeId"
    :tree-name="shareCollabTreeName"
  />
  <!-- 编辑族谱（仅 owner：名称 / 日期偏好 / 婚姻制度） -->
  <TreeSettingsDialog
    v-model="settingsDialogVisible"
    :tree-id="settingsTreeId"
    :tree-name="settingsTreeName"
    :date-calendar="settingsDateCalendar"
    :marriage-policy="settingsMarriagePolicy"
    :owner-user-id="settingsOwnerUserId"
    @save="handleSettingsSave"
  />
</template>

<script setup>
import {
  Connection,
  Delete,
  Download,
  EditPen,
  Right,
  Tickets,
} from "@element-plus/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import TreeExportDialog from "../dialogs/TreeExportDialog.vue";
import ShareCollabDialog from "../dialogs/ShareCollabDialog.vue";
import TreeSettingsDialog from "../dialogs/TreeSettingsDialog.vue";
import {
  exportTrees,
} from "../../services/treeDataExportService";
import { useTreeActions } from "../../composables/useTreeActions";
import {
  getTreeOwner,
  leaveCollaborator,
  listCollaborators,
  listInvites,
} from "../../services/collabService";
import {
  deleteCloudTree,
  setLocalCloudTs,
  updateTreeMeta,
} from "../../services/syncService";
import { MarriagePolicy, normalizeMarriagePolicy } from "../../config/relationTypes";
import { useAuthStore } from "../../stores/authStore";
import { useChangeReviewStore } from "../../stores/changeReviewStore";
import { useTreeListStore } from "../../stores/treeListStore";
import { useTreeStore } from "../../stores/treeStore";

const treeListStore = useTreeListStore();
const treeStore = useTreeStore();
const authStore = useAuthStore();
const { promptCreateTree, importFromFile } = useTreeActions();

const trees = computed(() => treeListStore.trees);
const ownedTrees = computed(() => treeListStore.ownedTrees);
const sharedTrees = computed(() => treeListStore.sharedTrees);
const activeTreeId = computed(() => treeListStore.activeTreeId);
const activeTreeName = computed(
  () => treeListStore.activeTree?.name ?? "未选择族谱",
);
const activeMyRole = computed(() => treeListStore.activeMyRole);
const isActiveEditor = computed(() => activeMyRole.value === "editor");

/** 当前激活族谱是否处于协作态（有效邀请或已有协作者；editor 直接视为协作中） */
const showCollabPill = ref(false);
/** 拥有者药丸展示的已加入协作人数 */
const collabCount = ref(0);
const showCollabCount = computed(
  () => showCollabPill.value && !isActiveEditor.value,
);

let collabRefreshSeq = 0;

async function refreshActiveCollab() {
  const seq = ++collabRefreshSeq;
  const id = activeTreeId.value;
  if (!id || !authStore.isLoggedIn) {
    showCollabPill.value = false;
    collabCount.value = 0;
    return;
  }
  // 协作者：人已在协作名单里，无需再查邀请（listInvites 仅 owner）
  if (isActiveEditor.value) {
    showCollabPill.value = true;
    collabCount.value = 0;
    return;
  }
  try {
    const [invites, collaborators] = await Promise.all([
      listInvites(id),
      listCollaborators(id),
    ]);
    if (seq !== collabRefreshSeq || activeTreeId.value !== id) return;
    collabCount.value = collaborators.length;
    showCollabPill.value = invites.length > 0 || collaborators.length > 0;
  } catch (e) {
    console.warn("[collab pill]", e);
    if (seq !== collabRefreshSeq || activeTreeId.value !== id) return;
    showCollabPill.value = false;
    collabCount.value = 0;
  }
}

watch(
  [activeTreeId, activeMyRole, () => authStore.isLoggedIn],
  () => {
    refreshActiveCollab();
  },
  { immediate: true },
);

const panelOpen = ref(false);
const wrapRef = ref(null);
/** 有 modal（确认框/对话框）打开时，暂停「点击外部关闭面板」 */
const modalOpen = ref(false);

function togglePanel() {
  panelOpen.value = !panelOpen.value;
}

const emit = defineEmits(["switch", "export-poster"]);

function handleSwitch(id) {
  if (id === activeTreeId.value) {
    panelOpen.value = false;
    return;
  }
  treeListStore.switchTree(id);
  emit("switch", id);
  panelOpen.value = false;
}

async function handleCreate() {
  const id = await promptCreateTree()
  if (id) {
    emit("switch", id)
    panelOpen.value = false
  }
}

// ── 编辑族谱设置 ─────────────────────────────────────────
const settingsDialogVisible = ref(false);
const settingsTreeId = ref("");
const settingsTreeName = ref("");
const settingsDateCalendar = ref("solar");
const settingsMarriagePolicy = ref("plural");
const settingsOwnerUserId = ref(null);

function openSettingsDialog(tree) {
  settingsTreeId.value = tree.id;
  settingsTreeName.value = tree.name;
  settingsDateCalendar.value = tree.dateCalendar === "lunar" ? "lunar" : "solar";
  settingsMarriagePolicy.value = normalizeMarriagePolicy(tree.marriagePolicy);
  // 草稿树不属于任何账号，重名判断不适用
  settingsOwnerUserId.value = tree.ownerUserId || null;
  settingsDialogVisible.value = true;
  panelOpen.value = false;
}

async function handleSettingsSave({ treeId, name, dateCalendar, marriagePolicy }) {
  const prevPolicy = normalizeMarriagePolicy(
    treeListStore.trees.find((t) => t.id === treeId)?.marriagePolicy,
  );

  // 顺序很关键：数据库有 trees_user_name_unique，重名会在云端被拒。
  // 先把云端改成功，再改本地 —— 否则云端一失败，本地已经改名，两边就对不上了。
  let cloudWarn = null;
  if (authStore.isLoggedIn) {
    try {
      const { updatedAt } = await updateTreeMeta(treeId, {
        name,
        dateCalendar,
        marriagePolicy,
      });
      setLocalCloudTs(treeId, updatedAt);
    } catch (e) {
      console.warn("[settings sync]", e);
      // 重名是「这个名称不能用」，必须拦在原地，本地也不能改
      if (e?.code === "TREE_NAME_TAKEN") {
        ElMessage.warning(e.message);
        return;
      }
      // 其余失败（尚未上云 / 网络）不阻塞本地改名：本地列表照常更新，
      // 只提示云端没同步上，保留原有的「本地优先」行为
      cloudWarn = e?.message ?? "请稍后重试";
    }
  }

  treeListStore.updateTreeSettings(treeId, { name, dateCalendar, marriagePolicy });

  if (
    marriagePolicy === MarriagePolicy.MONOGAMY &&
    prevPolicy !== MarriagePolicy.MONOGAMY
  ) {
    ElMessage.info("已改为「仅一段存续」，已有的多段存续婚姻会在数据校验中提示");
  }
  if (cloudWarn) {
    ElMessage.warning("本地已保存；云端同步失败：" + cloudWarn);
    return;
  }
  ElMessage.success(authStore.isLoggedIn ? "族谱设置已保存并同步" : "族谱设置已保存");
}

async function handleDelete(id, name) {
  // 允许删到零棵：删完由 Home 的空状态引导页接管（新建 / 导入），
  // 不再用「至少保留一个」把用户锁死在一棵没用的空树上。
  try {
    modalOpen.value = true;
    await ElMessageBox.confirm(
      `确认删除「${name}」？此操作不可撤销。`,
      "删除族谱",
      {
        confirmButtonText: "删除",
        cancelButtonText: "取消",
        type: "warning",
      },
    );
    modalOpen.value = false;
    if (authStore.isLoggedIn) {
      try {
        await deleteCloudTree(id);
      } catch (e) {
        console.warn("[deleteTree cloud]", e);
      }
    }
    const isActive = id === activeTreeId.value;
    treeListStore.deleteTree(id);
    if (isActive) {
      const newId = trees.value[0]?.id ?? null;
      if (newId) {
        treeListStore.switchTree(newId);
        emit("switch", newId);
      } else {
        // 删到零棵：清空画布数据，交给空状态引导页
        treeStore.members.splice(0);
        treeStore.relationships.splice(0);
        treeStore.currentMember = null;
        emit("switch", null);
      }
    }
  } catch {
    modalOpen.value = false;
  }
}

async function handleLeave(tree) {
  const id = tree.id;
  const name = tree.name;
  try {
    modalOpen.value = true;
    let ownerName = tree.ownerName || "";
    if (!ownerName && authStore.isLoggedIn) {
      try {
        const data = await getTreeOwner(id);
        ownerName = data?.ownerName || "";
        if (ownerName) treeListStore.setOwnerName(id, ownerName);
      } catch {
        // 忽略：文案回退为「对方」
      }
    }
    const who = ownerName || "对方";
    await ElMessageBox.confirm(
      `确认离开 ${who} 创建的「${name}」？`,
      "离开协作",
      {
        confirmButtonText: "离开",
        cancelButtonText: "取消",
        type: "warning",
      },
    );
    if (authStore.isLoggedIn) {
      try {
        await leaveCollaborator(id);
      } catch (e) {
        ElMessage.error("离开失败：" + (e?.message ?? ""));
        return;
      }
    }
    const isActive = id === activeTreeId.value;
    treeListStore.deleteTree(id);
    if (isActive) {
      const newId = trees.value[0]?.id ?? null;
      if (newId) {
        treeListStore.switchTree(newId);
        emit("switch", newId);
      } else {
        // 删到零棵：清空画布数据，交给空状态引导页
        treeStore.members.splice(0);
        treeStore.relationships.splice(0);
        treeStore.currentMember = null;
        emit("switch", null);
      }
    }
    ElMessage.success("已离开协作");
  } catch {
    modalOpen.value = false;
  }
}

// 点击外部关闭
// 注意：弹确认框时会把遮罩铺满视口，若继续按 mousedown 关闭面板，
// 首次点击会被面板关闭逻辑吞掉（表现为「确认框要点两次」）。
// 因此有 modal 打开时暂停该监听。
function onClickOutside(e) {
  if (modalOpen.value) return;
  if (wrapRef.value && !wrapRef.value.contains(e.target)) {
    panelOpen.value = false;
  }
}
onMounted(() => document.addEventListener("mousedown", onClickOutside));
onUnmounted(() => document.removeEventListener("mousedown", onClickOutside));

// ── 协作与分享对话框 ─────────────────────────────────────────
const shareCollabVisible = ref(false);
const shareCollabTreeId = ref(null);
const shareCollabTreeName = ref("");

function openShareCollabDialog(treeId, treeName) {
  if (!authStore.isLoggedIn) return;
  shareCollabTreeId.value = treeId;
  shareCollabTreeName.value = treeName;
  shareCollabVisible.value = true;
  panelOpen.value = false;
}

function openShareCollabForActive() {
  if (!activeTreeId.value) return;
  openShareCollabDialog(activeTreeId.value, activeTreeName.value);
}

// 对话框关闭后刷新药丸（创建/撤销邀请、增减协作者）
watch(shareCollabVisible, (visible, wasVisible) => {
  if (wasVisible && !visible) refreshActiveCollab();
});

/** 协作者看自己的提交（owner 也走同一入口，面板按角色切换文案） */
const reviewStore = useChangeReviewStore();

function openSubmitHistory(treeId) {
  // 发布走 treeStore（只装当前激活树），非激活树必须先切过去，
  // 否则审合写入的是 A 树、发布时推的是 B 树。
  if (treeId !== treeListStore.activeTreeId) treeListStore.switchTree(treeId);
  reviewStore.open(treeId);
  panelOpen.value = false;
}

// ── 导出（数据备份 / 海报）────────────────────────────────
const exportDialogVisible = ref(false);
const exportingTreeId = ref(null);
const exportingTreeName = ref("");
const exportingIsEmpty = ref(false);

function countTreeMembers(treeId) {
  if (!treeId) return 0;
  if (treeId === treeListStore.activeTreeId) {
    return treeStore.members.length;
  }
  try {
    const raw = localStorage.getItem(`zu_pu_tree_${treeId}`);
    const fd = raw ? JSON.parse(raw) : null;
    return Array.isArray(fd?.members) ? fd.members.length : 0;
  } catch {
    return 0;
  }
}

function openExportDialog(treeId, treeName) {
  exportingTreeId.value = treeId;
  exportingTreeName.value = treeName;
  exportingIsEmpty.value = countTreeMembers(treeId) === 0;
  exportDialogVisible.value = true;
  panelOpen.value = false;
}

function handleExportConfirm(payload) {
  if (payload?.type === "json") {
    if (!exportingTreeId.value || exportingIsEmpty.value) {
      if (exportingIsEmpty.value) ElMessage.warning("族谱为空，无法导出");
      payload.done?.();
      return;
    }
    exportTrees([exportingTreeId.value], treeListStore);
    ElMessage.success("已导出数据备份");
    payload.done?.();
    return;
  }
  if (exportingIsEmpty.value) {
    ElMessage.warning("族谱为空，无法导出海报");
    payload.done?.();
    return;
  }
  emit("export-poster", payload);
}

async function handleImport(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  e.target.value = ""; // 重置，允许重复导入同一文件
  const ids = await importFromFile(file)
  if (ids?.length) emit("switch", ids[0])
}
</script>

<style scoped>
.tree-switcher {
  position: relative;
  font-family: inherit;
}

.switcher-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

/* 触发按钮 */
.switcher-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(200, 196, 188, 0.6);
  border-radius: 10px;
  box-shadow: var(--gm-shadow-sm);
  cursor: pointer;
  color: var(--gm-text-primary);
  font-size: 13px;
  font-weight: 500;
  transition: background 0.15s;
  white-space: nowrap;
  max-width: 200px;
}
.switcher-trigger:hover {
  background: rgba(255, 255, 255, 0.85);
}

.collab-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 32px;
  min-width: 32px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(200, 196, 188, 0.6);
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  box-shadow: var(--gm-shadow-sm);
  color: #3f5c6e;
  cursor: pointer;
  font-size: 12px;
  font-family: inherit;
  font-weight: 500;
  transition: background 0.15s;
  flex-shrink: 0;
}
.collab-pill:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.85);
}
.collab-pill:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.collab-pill-icon {
  font-size: 14px;
}
.collab-pill-count {
  line-height: 1;
  min-width: 0.8em;
  text-align: center;
}

.tree-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 16px;
  height: 18px;
  line-height: 1;
}
.tree-icon-svg {
  display: block;
  overflow: visible;
}

.tree-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 140px;
}

.arrow {
  font-size: 12px;
  color: var(--gm-text-muted);
  transition: transform 0.2s;
  display: inline-block;
}
.arrow.open {
  transform: rotate(180deg);
}

/* 下拉面板 */
.switcher-panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  min-width: 260px;
  max-width: 320px;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid rgba(200, 196, 188, 0.6);
  border-radius: 12px;
  box-shadow: var(--gm-shadow-sm);
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.panel-label {
  font-size: 11px;
  color: var(--gm-text-muted);
  padding: 2px 8px 6px;
  letter-spacing: 0.04em;
}

.group-label {
  font-size: 11px;
  color: var(--gm-text-muted);
  padding: 6px 8px 2px;
  letter-spacing: 0.04em;
}

.tree-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 280px;
  overflow-y: auto;
}

.tree-item {
  display: flex;
  align-items: center;
  border-radius: 8px;
  padding: 5px 8px;
  gap: 6px;
  transition: background 0.12s;
}
.tree-item:hover {
  background: rgba(0, 0, 0, 0.04);
}
.tree-item.active {
  background: rgba(89, 140, 100, 0.12);
}

.item-name {
  flex: 1;
  font-size: 13px;
  color: var(--gm-text-primary);
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.tree-item.active .item-name {
  font-weight: 600;
  color: #4a7c57;
}

.role-badge {
  flex-shrink: 0;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 8px;
  line-height: 1.4;
}
.role-badge.editor {
  background: rgba(74, 124, 87, 0.12);
  color: #4a7c57;
  border: 1px solid rgba(74, 124, 87, 0.25);
}

.item-actions {
  display: flex;
  gap: 2px;
  opacity: 1;
  flex-shrink: 0;
}

.act-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  cursor: pointer;
  color: var(--gm-text-muted);
  padding: 3px 4px;
  border-radius: 4px;
  line-height: 1;
  transition:
    background 0.12s,
    color 0.12s;
}
.act-btn .el-icon {
  font-size: 13px;
}
.act-btn:hover {
  background: rgba(0, 0, 0, 0.06);
  color: var(--gm-text-primary);
}
.act-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
.del-btn:hover {
  background: rgba(220, 60, 60, 0.1);
  color: #c0392b;
}

.panel-divider {
  height: 1px;
  background: rgba(200, 196, 188, 0.5);
  margin: 4px 4px;
}

.new-tree-btn {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 13px;
  color: #4a7c57;
  font-weight: 500;
  padding: 6px 8px;
  border-radius: 8px;
  text-align: left;
  transition: background 0.12s;
}
.new-tree-btn:hover {
  background: rgba(89, 140, 100, 0.1);
}

/* 面板底部（新建 + 导入） */
.panel-footer {
  display: flex;
  align-items: center;
  gap: 6px;
}
.new-tree-btn {
  flex: 1;
}
.import-btn {
  display: inline-flex;
  align-items: center;
  background: none;
  border: none;
  cursor: pointer;
  font-size: 13px;
  color: var(--gm-text-muted);
  padding: 6px 8px;
  border-radius: 8px;
  white-space: nowrap;
  line-height: 1;
  transition:
    background 0.12s,
    color 0.12s;
}
.import-btn:hover {
  background: rgba(0, 0, 0, 0.05);
  color: var(--gm-text-primary);
}

/* 过渡动画 */
.panel-enter-active,
.panel-leave-active {
  transition:
    opacity 0.15s,
    transform 0.15s;
}
.panel-enter-from,
.panel-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
</style>
