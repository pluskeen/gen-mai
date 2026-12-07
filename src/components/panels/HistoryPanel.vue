<template>
  <el-drawer
    v-model="visible"
    title="操作历史"
    direction="rtl"
    size="340px"
  >
    <div class="hp-body">
      <p class="hp-tip">最多保留 10 条快照，点击「恢复」可还原到该时刻状态。</p>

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
              {{ formatTime(snap.ts) }} · {{ snap.members.length }} 位成员 · {{ snap.relationships.length }} 条关系
            </div>
          </div>
          <button class="hp-btn" @click="restore(i)">恢复</button>
        </div>
      </div>

      <div v-if="snapshots.length > 0" class="hp-clear-row">
        <button class="hp-clear-btn" @click="handleClearHistory">清除全部历史</button>
      </div>

      <div class="hp-recycle-head">回收站（{{ recycleItems.length }}）</div>
      <div v-if="recycleItems.length === 0" class="hp-empty hp-empty--small">
        <p>回收站为空</p>
      </div>
      <div v-else class="hp-list">
        <div
          v-for="item in recycleItems"
          :key="item.recycleId"
          class="hp-item"
        >
          <div class="hp-info">
            <div class="hp-desc">{{ item.member?.name || `#${item.member?.id}` }}</div>
            <div class="hp-meta">
              {{ formatTime(item.deletedAt) }} · {{ item.relationships?.length || 0 }} 条关系
            </div>
          </div>
          <button class="hp-btn" @click="restoreRecycle(item.recycleId)">恢复</button>
          <button class="hp-btn hp-btn--danger" @click="purgeRecycle(item.recycleId)">彻底删除</button>
        </div>
      </div>
      <div v-if="recycleItems.length > 0" class="hp-clear-row">
        <button class="hp-clear-btn" @click="clearRecycle">清空回收站</button>
      </div>
    </div>
  </el-drawer>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { clearHistory, getSnapshots } from '../../services/historyService'
import { useTreeStore } from '../../stores/treeStore'
import { useTreeListStore } from '../../stores/treeListStore'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'restored'])

const visible = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v),
})

const treeStore   = useTreeStore()
const treeListStore = useTreeListStore()
const recycleItems  = computed(() => treeStore.recycleBin)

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
  const snap = snapshots.value[index]
  if (!snap) return
  try {
    await ElMessageBox.confirm(
      `恢复到「${snap.desc}」（${formatTime(snap.ts)}）的状态？当前未保存的变更将丢失。`,
      '恢复历史记录',
      { confirmButtonText: '确认恢复', cancelButtonText: '取消', type: 'warning' }
    )
    treeStore.members.splice(0, treeStore.members.length,
      ...JSON.parse(JSON.stringify(snap.members)))
    treeStore.relationships.splice(0, treeStore.relationships.length,
      ...JSON.parse(JSON.stringify(snap.relationships)))
    treeStore.normalizeUnions()
    treeStore.setKinshipMode(snap.kinshipMode ?? 'default')
    ElMessage.success('已恢复')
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

async function restoreRecycle(recycleId) {
  const ok = treeStore.restoreFromRecycle(recycleId)
  if (ok) {
    ElMessage.success('已从回收站恢复')
    snapshots.value = getSnapshots(treeListStore.activeTreeId)
    emit('restored')
  } else {
    ElMessage.warning('恢复失败，可能成员已存在')
  }
}

async function purgeRecycle(recycleId) {
  try {
    await ElMessageBox.confirm(
      '确认彻底删除该回收站记录？删除后不可恢复。',
      '彻底删除',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }
    )
    const ok = treeStore.purgeFromRecycle(recycleId)
    if (ok) {
      ElMessage.success('已彻底删除')
      emit('restored')
    }
  } catch { /* 用户取消 */ }
}

async function clearRecycle() {
  try {
    await ElMessageBox.confirm(
      '确认清空回收站？清空后将无法恢复。',
      '清空回收站',
      { confirmButtonText: '清空', cancelButtonText: '取消', type: 'warning' }
    )
    treeStore.clearRecycleBin()
    ElMessage.success('回收站已清空')
    emit('restored')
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
.hp-empty--small {
  padding: 8px 0 4px;
  text-align: left;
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
.hp-btn--danger {
  border-color: rgba(220, 60, 60, 0.35);
  color: #c0392b;
}
.hp-btn--danger:hover {
  background: rgba(220, 60, 60, 0.08);
}

.hp-recycle-head {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  margin-top: 8px;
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
