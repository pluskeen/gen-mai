<template>
  <el-drawer
    v-model="visible"
    title="操作历史"
    direction="rtl"
    size="340px"
  >
    <div class="hp-body">
      <p class="hp-tip">最多保留 10 条。每条是该操作发生前的整图，点「恢复」即撤销该操作（可找回误删成员）。</p>

      <div v-if="snapshots.length === 0" class="hp-empty">
        <div class="hp-empty-icon">📋</div>
        <p>暂无操作记录</p>
      </div>

      <div v-else class="hp-list">
        <div
          v-for="(snap, i) in snapshots"
          :key="snap.ts"
          class="hp-item"
        >
          <div class="hp-info">
            <div class="hp-desc">{{ snap.desc }}</div>
            <div class="hp-meta">
              {{ formatTime(snap.ts) }} · 操作前 {{ snap.members.length }} 人 / {{ snap.relationships.length }} 条关系
            </div>
          </div>
          <button
            class="hp-btn"
            :class="{ 'hp-btn--disabled': readonly }"
            :disabled="readonly"
            @click="restore(i)"
          >
            恢复
          </button>
        </div>
      </div>

      <div v-if="snapshots.length > 0" class="hp-clear-row">
        <button class="hp-clear-btn" @click="handleClearHistory">清除全部历史</button>
      </div>
    </div>
  </el-drawer>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref, watch } from 'vue'
import {
  clearHistory,
  getSnapshots,
  restoreSnapshotForTree,
} from '../../services/historyService'
import { useChangeReviewStore } from '../../stores/changeReviewStore'
import { useTreeStore } from '../../stores/treeStore'
import { useTreeListStore } from '../../stores/treeListStore'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  /** 协作者未对齐云端时不允许恢复快照（会直接改本机树，§1.1 B） */
  readonly: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'restored'])

const visible = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v),
})

const treeStore   = useTreeStore()
const treeListStore = useTreeListStore()
const changeReviewStore = useChangeReviewStore()

// 每次打开抽屉时从 localStorage 刷新
const snapshots = ref([])
watch(
  () => props.modelValue,
  isOpen => {
    if (isOpen) snapshots.value = getSnapshots(treeListStore.activeTreeId)
  },
  { immediate: true }
)

async function restore(index) {
  if (props.readonly) {
    ElMessage.warning('云端已更新，请先合并后再恢复')
    return
  }
  const treeId = treeListStore.activeTreeId
  if (!treeId) return
  // 快照恢复是「用内存整树覆盖」：内存里装的必须是这棵树（§4.7）
  if (treeStore.loadedTreeId !== treeId) {
    ElMessage.warning('请先切换到该族谱再恢复历史')
    return
  }
  const snap = snapshots.value[index]
  if (!snap) return
  try {
    await ElMessageBox.confirm(
      `撤销「${snap.desc}」（${formatTime(snap.ts)}），恢复到该操作之前？\n当前未保存的变更将丢失。`,
      '恢复历史记录',
      { confirmButtonText: '确认恢复', cancelButtonText: '取消', type: 'warning' }
    )
    // 回滚是整树覆盖：本机「已接受、待同步」的内容可能已被撤回，
    // restoreSnapshotForTree 会一并作废清单（否则下次同步会把包标成 accepted，
    // 而正式版里并没有它们的内容）。
    restoreSnapshotForTree(treeStore, changeReviewStore, treeId, snap)
    ElMessage.success('已恢复到操作前状态')
    visible.value = false
    emit('restored')
  } catch { /* 用户取消 */ }
}

async function handleClearHistory() {
  try {
    await ElMessageBox.confirm(
      '确认清除当前族谱的全部历史记录？',
      '清除历史',
      { confirmButtonText: '清除', cancelButtonText: '取消', type: 'warning' }
    )
    clearHistory(treeListStore.activeTreeId)
    snapshots.value = []
    ElMessage.success('历史记录已清除')
  } catch { /* 用户取消 */ }
}

function formatTime(ts) {
  const d    = new Date(ts)
  const now  = new Date()
  const diff = Math.floor((now - d) / 1000)
  if (diff < 60)    return '刚刚'
  if (diff < 3600)  return `${Math.floor(diff / 60)} 分前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  return d.toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric',
    hour: '2-digit',  minute: '2-digit',
  })
}
</script>

<style scoped>
.hp-body {
  padding: 0 4px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hp-tip {
  font-size: 12px;
  color: var(--gm-text-muted, #999);
  margin: 0;
  line-height: 1.6;
}

.hp-empty {
  text-align: center;
  padding: 40px 0;
  color: var(--gm-text-muted, #aaa);
  font-size: 13px;
}
.hp-empty-icon { font-size: 32px; margin-bottom: 8px; }
.hp-empty p { margin: 0; }

.hp-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.hp-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid rgba(200, 196, 188, 0.55);
  background: rgba(255, 255, 255, 0.5);
  transition: background 0.12s;
}
.hp-item:hover { background: rgba(255, 255, 255, 0.85); }

.hp-info {
  flex: 1;
  min-width: 0;
}

.hp-desc {
  font-size: 13px;
  font-weight: 500;
  color: var(--gm-text-primary, #333);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hp-meta {
  font-size: 11px;
  color: var(--gm-text-muted, #999);
  margin-top: 2px;
}

.hp-btn {
  flex-shrink: 0;
  padding: 4px 10px;
  border: 1px solid rgba(74, 124, 87, 0.4);
  border-radius: 6px;
  background: none;
  color: #4a7c57;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.12s;
}
.hp-btn:hover { background: rgba(74, 124, 87, 0.1); }
.hp-btn--disabled,
.hp-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.hp-clear-row {
  padding-top: 4px;
  border-top: 1px solid rgba(200, 196, 188, 0.4);
  display: flex;
  justify-content: flex-end;
}
.hp-clear-btn {
  background: none;
  border: 1px solid rgba(220, 60, 60, 0.3);
  color: #c0392b;
  border-radius: 6px;
  padding: 4px 12px;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.12s;
}
.hp-clear-btn:hover { background: rgba(220, 60, 60, 0.07); }
</style>
