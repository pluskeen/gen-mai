<template>
  <el-dialog
    :model-value="modelValue"
    :title="`提交给「${treeName}」维护人`"
    width="520px"
    align-center
    :close-on-click-modal="false"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <div class="csd-body">
      <!-- 数量摘要：数字优先，一行说清 -->
      <p class="csd-summary">{{ summaryText }}</p>

      <!-- 删除类单独占一行并显红：这是唯一不可撤销的部分 -->
      <p v-if="deleteText" class="csd-danger">{{ deleteText }}</p>

      <ul class="csd-list">
        <li
          v-for="line in lines"
          :key="line.id"
          class="csd-item"
          :class="`csd-item--${line.tone}`"
        >
          <span class="csd-bar"></span>
          <span class="csd-text">{{ line.text }}</span>
        </li>
      </ul>

      <p class="csd-note">提交后需等维护人合并，期间你的改动不会直接生效。</p>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="emit('confirm')">
        提交 {{ items.length }} 条变更
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed } from 'vue'
import { summarizeItems } from '../../services/changeSummary'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeName: { type: String, default: '当前族谱' },
  items: { type: Array, default: () => [] },
  members: { type: Array, default: () => [] },
  relationships: { type: Array, default: () => [] },
  submitting: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'confirm'])

const summary = computed(() => summarizeItems(props.items, {
  members: props.members,
  relationships: props.relationships,
}))
const lines = computed(() => summary.value.lines)
const summaryText = computed(() => summary.value.text || '没有需要提交的改动')

/** 删除类单列：用户必须在确认框里再读一次 */
const deleteText = computed(() => {
  const { delete: del, relation } = summary.value.counts
  const relationDeletes = props.items.filter(it => it.kind === 'relation_delete').length
  const parts = []
  if (del) parts.push(`${del} 人`)
  if (relationDeletes) parts.push(`${relationDeletes} 条关系`)
  void relation
  return parts.length ? `其中删除 ${parts.join('、')}，删除后无法撤销。` : ''
})
</script>

<style scoped>
.csd-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.csd-summary {
  margin: 0;
  font-size: 13px;
  color: var(--gm-text-primary);
  line-height: 1.6;
}

.csd-danger {
  margin: 0;
  font-size: 12px;
  color: #c0392b;
  line-height: 1.5;
}

.csd-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 320px;
  overflow-y: auto;
}

.csd-item {
  display: flex;
  align-items: stretch;
  gap: 8px;
  padding: 6px 10px 6px 0;
  border-radius: 6px;
  background: rgba(245, 243, 238, 0.55);
  border: 1px solid rgba(200, 196, 188, 0.4);
}

/* 左侧色条承载语义：绿=新增，墨青=修改，红=删除 */
.csd-bar {
  width: 3px;
  border-radius: 2px;
  flex-shrink: 0;
}
.csd-item--add .csd-bar    { background: #4a7c57; }
.csd-item--update .csd-bar { background: #3f5c6e; }
.csd-item--danger .csd-bar { background: #a63d32; }

.csd-text {
  font-size: 12px;
  line-height: 1.5;
  color: var(--gm-text-primary);
  word-break: break-word;
}

.csd-item--danger .csd-text { color: #a63d32; }

.csd-note {
  margin: 0;
  font-size: 12px;
  color: var(--gm-text-muted);
  line-height: 1.6;
}
</style>
