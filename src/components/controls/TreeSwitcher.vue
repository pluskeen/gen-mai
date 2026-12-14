<template>
  <div class="tree-switcher" ref="wrapRef">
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
                  :title="authStore.isLoggedIn ? '邀请协作' : '登录后可邀请协作'"
                  @click.stop="openCollabDialog(tree.id, tree.name)"
                >
                  <el-icon><Connection /></el-icon>
                </button>
                <button
                  class="act-btn"
                  :disabled="!authStore.isLoggedIn"
                  :title="authStore.isLoggedIn ? '分享只读链接' : '登录后可分享只读链接'"
                  @click.stop="openShareDialog(tree.id, tree.name)"
                >
                  <el-icon><Share /></el-icon>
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
                  :disabled="trees.length <= 1"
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
                  title="导出（数据备份 / 海报）"
                  @click.stop="openExportDialog(tree.id, tree.name)"
                >
                  <el-icon><Download /></el-icon>
                </button>
                <button
                  v-if="tree.myRole === 'editor'"
                  class="act-btn"
                  title="编辑族谱"
                  @click.stop="openSettingsDialog(tree)"
                >
                  <el-icon><EditPen /></el-icon>
                </button>
                <button
                  class="act-btn del-btn"
                  title="离开协作"
                  @click.stop="handleLeave(tree.id, tree.name)"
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
  <!-- 只读分享对话框 -->
  <ShareDialog
    v-model="shareDialogVisible"
    :tree-id="sharingTreeId"
    :tree-name="sharingTreeName"
  />
  <!-- 协作邀请对话框 -->
  <CollabDialog
    v-model="collabDialogVisible"
    :tree-id="collabTreeId"
    :tree-name="collabTreeName"
  />
  <!-- 编辑族谱（名称 / 日期偏好） -->
  <TreeSettingsDialog
    v-model="settingsDialogVisible"
    :tree-id="settingsTreeId"
    :tree-name="settingsTreeName"
    :date-calendar="settingsDateCalendar"
    :marriage-policy="settingsMarriagePolicy"
    :my-role="settingsMyRole"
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
  Share,
} from "@element-plus/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, onMounted, onUnmounted, ref } from "vue";
import TreeExportDialog from "../dialogs/TreeExportDialog.vue";
import ShareDialog from "../dialogs/ShareDialog.vue";
import CollabDialog from "../dialogs/CollabDialog.vue";
import TreeSettingsDialog from "../dialogs/TreeSettingsDialog.vue";
import {
  applyImport,
  exportTrees,
  parseImportFile,
} from "../../services/treeDataExportService";
import { leaveCollaborator } from "../../services/collabService";
import {
  deleteCloudTree,
  setLocalCloudTs,
  updateTreeMeta,
} from "../../services/syncService";
import { MarriagePolicy, normalizeMarriagePolicy } from "../../config/relationTypes";
import { useAuthStore } from "../../stores/authStore";
import { useTreeListStore } from "../../stores/treeListStore";
import { useTreeStore } from "../../stores/treeStore";

const treeListStore = useTreeListStore();
const treeStore = useTreeStore();
const authStore = useAuthStore();

const trees = computed(() => treeListStore.trees);
const ownedTrees = computed(() => treeListStore.ownedTrees);
const sharedTrees = computed(() => treeListStore.sharedTrees);
const activeTreeId = computed(() => treeListStore.activeTreeId);
const activeTreeName = computed(
  () => treeListStore.activeTree?.name ?? "未选择族谱",
);

const panelOpen = ref(false);
const wrapRef = ref(null);

function togglePanel() {
  panelOpen.value = !panelOpen.value;
}

const emit = defineEmits(["switch", "export-poster"]);

function treeRole(tree) {
  return tree?.myRole || "owner";
}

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
  try {
    const { value: name } = await ElMessageBox.prompt(
      "请输入族谱名称",
      "新建族谱",
      {
        confirmButtonText: "创建",
        cancelButtonText: "取消",
        inputValue: `族谱 ${trees.value.length + 1}`,
        inputValidator: (v) => (v?.trim() ? true : "名称不能为空"),
      },
    );
    const id = treeListStore.createTree(name.trim());
    treeListStore.switchTree(id);
    emit("switch", id);
    panelOpen.value = false;
  } catch {}
}

// ── 编辑族谱设置 ─────────────────────────────────────────
const settingsDialogVisible = ref(false);
const settingsTreeId = ref("");
const settingsTreeName = ref("");
const settingsDateCalendar = ref("solar");
const settingsMarriagePolicy = ref("plural");
const settingsMyRole = ref("owner");

function openSettingsDialog(tree) {
  settingsTreeId.value = tree.id;
  settingsTreeName.value = tree.name;
  settingsDateCalendar.value = tree.dateCalendar === "lunar" ? "lunar" : "solar";
  settingsMarriagePolicy.value = normalizeMarriagePolicy(tree.marriagePolicy);
  settingsMyRole.value = treeRole(tree);
  settingsDialogVisible.value = true;
  panelOpen.value = false;
}

async function handleSettingsSave({ treeId, name, dateCalendar, marriagePolicy }) {
  const role = settingsMyRole.value || "owner";
  const prevPolicy = normalizeMarriagePolicy(
    treeListStore.trees.find((t) => t.id === treeId)?.marriagePolicy,
  );
  const patch = { name };
  if (role === "owner") {
    patch.dateCalendar = dateCalendar;
    patch.marriagePolicy = marriagePolicy;
  }
  treeListStore.updateTreeSettings(treeId, patch);
  if (
    role === "owner" &&
    marriagePolicy === MarriagePolicy.MONOGAMY &&
    prevPolicy !== MarriagePolicy.MONOGAMY
  ) {
    ElMessage.info("已改为「仅一段存续」，已有的多段存续婚姻会在数据校验中提示");
  }
  if (!authStore.isLoggedIn) {
    ElMessage.success("族谱设置已保存");
    return;
  }
  try {
    const { updatedAt } = await updateTreeMeta(
      treeId,
      { name, dateCalendar, marriagePolicy },
      { myRole: role },
    );
    setLocalCloudTs(treeId, updatedAt);
    ElMessage.success("族谱设置已保存并同步");
  } catch (e) {
    console.warn("[settings sync]", e);
    ElMessage.warning(
      "本地已保存；云端同步失败：" + (e?.message ?? "请稍后手动同步"),
    );
  }
}

async function handleDelete(id, name) {
  if (trees.value.length <= 1) {
    ElMessage.warning("至少保留一个族谱");
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认删除「${name}」？此操作不可撤销。`,
      "删除族谱",
      {
        confirmButtonText: "删除",
        cancelButtonText: "取消",
        type: "warning",
      },
    );
    if (authStore.isLoggedIn) {
      try {
        await deleteCloudTree(id);
      } catch (e) {
        console.warn("[deleteTree cloud]", e);
      }
    }
    const isActive = id === activeTreeId.value;
    treeListStore.deleteTree(id);
    if (isActive && trees.value.length > 0) {
      const newId = trees.value[0].id;
      treeListStore.switchTree(newId);
      emit("switch", newId);
    }
  } catch {}
}

async function handleLeave(id, name) {
  try {
    await ElMessageBox.confirm(
      `确认离开「${name}」？将从本机移除该族谱，云端数据不受影响。`,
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
    if (isActive && trees.value.length > 0) {
      const newId = trees.value[0].id;
      treeListStore.switchTree(newId);
      emit("switch", newId);
    }
    ElMessage.success("已离开协作");
  } catch {}
}

// 点击外部关闭
function onClickOutside(e) {
  if (wrapRef.value && !wrapRef.value.contains(e.target)) {
    panelOpen.value = false;
  }
}
onMounted(() => document.addEventListener("mousedown", onClickOutside));
onUnmounted(() => document.removeEventListener("mousedown", onClickOutside));

// ── 协作对话框 ───────────────────────────────────────────────
const collabDialogVisible = ref(false);
const collabTreeId = ref(null);
const collabTreeName = ref("");

function openCollabDialog(treeId, treeName) {
  if (!authStore.isLoggedIn) return;
  collabTreeId.value = treeId;
  collabTreeName.value = treeName;
  collabDialogVisible.value = true;
  panelOpen.value = false;
}

// ── 分享对话框 ───────────────────────────────────────────────
const shareDialogVisible = ref(false);
const sharingTreeId = ref(null);
const sharingTreeName = ref("");

function openShareDialog(treeId, treeName) {
  if (!authStore.isLoggedIn) return;
  // 空族谱无需分享
  try {
    const raw = localStorage.getItem(`zu_pu_tree_${treeId}`);
    const data = raw ? JSON.parse(raw) : null;
    if (!data?.members?.length) {
      panelOpen.value = false;
      ElMessage.warning("族谱还没有成员，添加后再分享吧");
      return;
    }
  } catch {}

  sharingTreeId.value = treeId;
  sharingTreeName.value = treeName;
  shareDialogVisible.value = true;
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
  try {
    const text = await file.text();
    const { toImport, conflicts } = parseImportFile(text, treeListStore);

    const results = [];

    // 无冲突的直接导入
    for (const tree of toImport) {
      results.push(applyImport(tree, treeListStore, "new"));
    }

    // 有冲突的逐个询问用户
    for (const tree of conflicts) {
      try {
        await ElMessageBox.confirm(
          `「${tree.name}」在本地已存在，如何处理？`,
          "导入冲突",
          {
            confirmButtonText: "覆盖本地",
            cancelButtonText: "另存副本",
            distinguishCancelAndClose: true,
            type: "warning",
          },
        );
        results.push(applyImport(tree, treeListStore, "overwrite"));
      } catch (action) {
        if (action === "cancel") {
          results.push(applyImport(tree, treeListStore, "duplicate"));
        }
        // close = 跳过
      }
    }

    if (results.length > 0) {
      treeListStore.switchTree(results[0].id);
      emit("switch", results[0].id);
      ElMessage.success(`成功导入 ${results.length} 个族谱`);
    }
  } catch (err) {
    ElMessage.error("导入失败：" + (err.message ?? "文件格式错误"));
  }
}
</script>

<style scoped>
.tree-switcher {
  position: relative;
  font-family: inherit;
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
