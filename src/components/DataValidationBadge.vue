<template>
  <div v-if="showBadge" class="dv-badge" :class="badgeClass" @click="dialogVisible = true">
    {{ badgeText }}
  </div>
  <DataValidationDialog
    v-model="dialogVisible"
    :issues="visibleIssues"
    @refresh="$emit('refresh')"
    @locate-member="$emit('locate-member', $event)"
    @edit-member="$emit('edit-member', $event)"
    @ignore-issues="handleIgnoreIssues"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import DataValidationDialog from './dialogs/DataValidationDialog.vue'

const props = defineProps({
  errors:   { type: Array, default: () => [] },
  warnings: { type: Array, default: () => [] },
  isEmpty:  { type: Boolean, default: false },
})
defineEmits(['refresh', 'locate-member', 'edit-member'])

const dialogVisible = ref(false)
const ignoredIssueIds = ref(new Set())

const allIssues = computed(() => [...(props.errors ?? []), ...(props.warnings ?? [])])

watch(allIssues, () => {
  const valid = new Set(allIssues.value.map(i => i.id))
  ignoredIssueIds.value = new Set([...ignoredIssueIds.value].filter(id => valid.has(id)))
})

const visibleIssues = computed(() =>
  allIssues.value.filter(i => !ignoredIssueIds.value.has(i.id))
)

const hasIssues = computed(() => visibleIssues.value.length > 0)

const errorCount = computed(() =>
  visibleIssues.value.filter(i => i.severity === 'error').length
)

const warningCount = computed(() =>
  visibleIssues.value.filter(i => i.severity !== 'error').length
)

function handleIgnoreIssues(ids) {
  const next = new Set(ignoredIssueIds.value)
  ids.forEach(id => next.add(id))
  ignoredIssueIds.value = next
}

const showBadge = computed(() => props.isEmpty || hasIssues.value)

const badgeClass = computed(() => {
  if (props.isEmpty) return 'dv-badge--empty'
  if (errorCount.value > 0) return 'dv-badge--error'
  return 'dv-badge--warning'
})

const badgeText = computed(() => {
  if (props.isEmpty) return '空图谱'
  const parts = []
  if (errorCount.value) parts.push(`${errorCount.value} 个错误`)
  if (warningCount.value) parts.push(`${warningCount.value} 个警告`)
  return parts.join(' · ')
})
</script>

<style scoped>
.dv-badge {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 0 12px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  box-shadow: var(--gm-shadow-sm);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  transition: background 0.15s, opacity 0.15s;
}
.dv-badge:hover { opacity: 0.9; }

.dv-badge--error {
  background: rgba(253, 232, 232, 0.92);
  color: #c0392b;
  border: 1px solid rgba(192, 57, 43, 0.3);
}

.dv-badge--warning {
  background: rgba(254, 246, 224, 0.92);
  color: #b07d2a;
  border: 1px solid rgba(176, 125, 42, 0.3);
}

.dv-badge--empty {
  background: var(--gm-panel-bg);
  color: var(--gm-text-muted);
  border: 1px solid rgba(200, 196, 188, 0.6);
}
</style>
