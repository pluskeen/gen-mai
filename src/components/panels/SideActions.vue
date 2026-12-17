<template>
  <div class="side-actions">
    <!-- 添加成员：仅图谱为空时显示 -->
    <div
      v-if="isEmpty"
      class="side-btn side-btn--glow"
      :class="{ 'side-btn--disabled': readonly }"
      @click="!readonly && emit('add-member')"
    >
      <el-icon><Plus /></el-icon>
      <span>添加成员</span>
    </div>

    <div
      v-if="!hasMember"
      class="side-btn"
      :class="{ 'side-btn--disabled': readonly }"
      @click="!readonly && emit('add-sample')"
    >
      <el-icon><MagicStick /></el-icon>
      <span>添加示例</span>
    </div>

    <!-- 选中成员时的快捷入口：就地操作用右键/长按；侧栏仅保留高频扩树与称呼 -->
    <div
      v-if="currentMember"
      class="side-btn side-btn--action"
      :class="{ 'side-btn--disabled': readonly }"
      @click="!readonly && emit('quick-add')"
    >
      <el-icon><CirclePlus /></el-icon>
      <span>快速添加</span>
    </div>
    <div
      v-if="currentMember && (currentHasChildren || currentMember.isSpouseMember)"
      class="side-btn side-btn--action"
      :class="{ 'side-btn--disabled': readonly }"
      @click="!readonly && emit('spouse-member-manage')"
    >
      <el-icon><UserFilled /></el-icon>
      <span>子女归属</span>
    </div>

    <!-- 称呼查询：选中成员时显示（只读也可用） -->
    <div v-if="currentMember" class="side-btn side-btn--review" @click="emit('kinship-review')">
      <el-icon><DataAnalysis /></el-icon>
      <span>称呼查询</span>
    </div>

    <div class="side-btn side-btn--history" @click="emit('history')">
      <el-icon><Clock /></el-icon>
      <span>操作历史</span>
    </div>

    <!-- 批量删除 -->
    <div
      v-if="hasMember && !selectMode"
      class="side-btn side-btn--danger"
      :class="{ 'side-btn--disabled': readonly }"
      @click="!readonly && emit('enter-select-mode')"
    >
      <el-icon><Delete /></el-icon>
      <span>批量删除</span>
    </div>
    <div v-if="selectMode && !readonly" class="sa-select-row">
      <div class="side-btn side-btn--danger side-btn--compact"
        :class="{ 'side-btn--disabled': selectedCount === 0 }"
        @click="selectedCount > 0 && emit('confirm-delete')"
      >
        <el-icon><Delete /></el-icon>
        <span>已选 {{ selectedCount }} 人</span>
      </div>
      <div class="side-btn side-btn--compact sa-cancel-btn" @click="emit('exit-select-mode')">
        <el-icon><Close /></el-icon>
      </div>
    </div>

    <!-- 清空图谱 -->
    <div
      v-if="hasMember"
      class="side-btn side-btn--danger"
      :class="{ 'side-btn--disabled': readonly }"
      @click="!readonly && emit('clear-all')"
    >
      <el-icon><Close /></el-icon>
      <span>清空图谱</span>
    </div>
  </div>
</template>

<script setup>
import { CirclePlus, Clock, Close, DataAnalysis, Delete, MagicStick, Plus, UserFilled } from '@element-plus/icons-vue'

defineProps({
  isEmpty:          { type: Boolean, default: false },
  currentMember:    { type: Object,  default: null },
  currentHasChildren: { type: Boolean, default: false },
  selectMode:       { type: Boolean, default: false },
  selectedCount:    { type: Number,  default: 0 },
  hasMember:        { type: Boolean, default: false },
  /** 协作者未对齐云端：编辑类入口置灰，查询/历史仍可用 */
  readonly:         { type: Boolean, default: false },
})
const emit = defineEmits(['add-member', 'add-sample', 'clear-all', 'kinship-review', 'history', 'enter-select-mode', 'exit-select-mode', 'confirm-delete', 'quick-add', 'spouse-member-manage'])
</script>

<style scoped>
.side-actions {
  position: fixed;
  right: 20px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 10px;
  z-index: 100;
}

.side-btn {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 9px 15px;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-radius: 8px;
  cursor: pointer;
  font-size: 13px;
  color: var(--gm-text-primary);
  box-shadow: var(--gm-shadow-sm);
  border: 1px solid rgba(200, 196, 188, 0.6);
  transition: box-shadow 0.2s, background 0.2s;
  white-space: nowrap;
  user-select: none;
}

.side-btn:hover {
  background: var(--gm-card-hover);
  box-shadow: var(--gm-shadow-md);
}

.side-btn .el-icon {
  font-size: 15px;
  color: var(--gm-text-muted);
  position: relative;
  top: 1px;
}

.side-btn--danger { color: #a05858; }
.side-btn--danger .el-icon { color: #a05858; }
.side-btn--danger:hover {
  background: rgba(160, 88, 88, 0.08);
  color: #c0504d;
}

@keyframes glow-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(61, 110, 153, 0.5), var(--gm-shadow-sm); }
  50%       { box-shadow: 0 0 0 8px rgba(61, 110, 153, 0), var(--gm-shadow-md); }
}

.side-btn--glow {
  animation: glow-pulse 1.8s ease-in-out infinite;
  border-color: rgba(61, 110, 153, 0.6);
  background: rgba(61, 110, 153, 0.08);
  color: #3d6e99;
}
.side-btn--glow .el-icon { color: #3d6e99; }

.side-btn--review {
  color: #5c7a4e;
  border-color: rgba(92, 122, 78, 0.4);
}
.side-btn--review .el-icon { color: #5c7a4e; }
.side-btn--review:hover {
  background: rgba(92, 122, 78, 0.08);
  color: #3e5e32;
}

.side-btn--action {
  color: #3d6e99;
  border-color: rgba(61, 110, 153, 0.4);
}
.side-btn--action .el-icon { color: #3d6e99; }
.side-btn--action:hover {
  background: rgba(61, 110, 153, 0.08);
  color: #2a5278;
}

.side-btn--history {
  color: #6b6b6b;
  border-color: rgba(120, 120, 120, 0.35);
}
.side-btn--history .el-icon { color: #6b6b6b; }
.side-btn--history:hover {
  background: rgba(100, 100, 100, 0.07);
  color: #333;
}

.side-btn--disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.sa-select-row {
  display: flex;
  flex-direction: row;
  gap: 6px;
}

.side-btn--compact {
  padding: 9px 10px;
  flex: 1;
  justify-content: center;
}

.sa-cancel-btn {
  flex: 0 0 auto;
  width: 36px;
  padding: 9px 0;
}

</style>
