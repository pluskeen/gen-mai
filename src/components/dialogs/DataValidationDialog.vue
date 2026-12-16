<template>
  <el-dialog
    :model-value="modelValue"
    :title="`数据健康中心（${titleText}）`"
    width="760px"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="dvd-body">
      <div class="dvd-summary">
        <div class="dvd-summary-card dvd-summary-card--all">
          <div class="label">总问题</div>
          <div class="value">{{ issues.length }}</div>
        </div>
        <div class="dvd-summary-card dvd-summary-card--error">
          <div class="label">错误</div>
          <div class="value">{{ errorCount }}</div>
        </div>
        <div class="dvd-summary-card dvd-summary-card--warning">
          <div class="label">警告</div>
          <div class="value">{{ warningCount }}</div>
        </div>
      </div>

      <div class="dvd-toolbar">
        <el-radio-group v-model="severityFilter" size="small">
          <el-radio-button label="all">全部</el-radio-button>
          <el-radio-button label="error">仅错误</el-radio-button>
          <el-radio-button label="warning">仅警告</el-radio-button>
        </el-radio-group>

        <div class="dvd-toolbar-actions">
          <el-button size="small" @click="$emit('refresh')">重新检测</el-button>
          <el-button size="small" :disabled="!selectedIssueIds.length" @click="ignoreSelected">
            批量忽略（{{ selectedIssueIds.length }}）
          </el-button>
        </div>
      </div>

      <el-empty v-if="!filteredIssues.length" description="当前筛选条件下暂无问题" :image-size="80" />

      <template v-for="group in groupedIssues" :key="group.code">
        <div class="dvd-group-title" :class="group.severity">
          <span>{{ groupLabel(group) }}</span>
          <span class="dvd-group-count">{{ group.items.length }}</span>
        </div>

        <div v-for="issue in group.items" :key="issue.id" class="dvd-item" :class="issue.severity">
          <div class="dvd-check">
            <el-checkbox :model-value="selectedSet.has(issue.id)" @change="(v) => setSelected(issue.id, v)" />
          </div>

          <div class="dvd-main">
            <div class="dvd-line1">
              <span class="dvd-name">{{ memberLabel(issue) }}</span>
              <span class="dvd-code">{{ issue.code }}</span>
              <span class="dvd-msg">{{ issue.message }}</span>
            </div>

            <div v-if="issue.detail" class="dvd-detail">{{ issue.detail }}</div>
            <div v-if="issue.suggestion" class="dvd-suggestion">修复建议：{{ issue.suggestion }}</div>

            <div v-if="!readonly" class="dvd-actions">
              <el-button size="small" link @click="$emit('locate-member', issue)">定位到画布</el-button>
              <el-button size="small" link @click="$emit('edit-member', issue)">打开成员编辑</el-button>
            </div>
          </div>
        </div>
      </template>
    </div>
    <template #footer>
      <div class="dvd-footer-left">
        <el-popover trigger="hover" placement="top-start" :width="360">
          <template #reference>
            <el-button text type="info">批量修复建议</el-button>
          </template>
          <div class="dvd-fix-tip">
            <div>1. 优先处理错误（红色）后再处理警告。</div>
            <div>2. 先删重复关系，再补缺失关系，最后校正日期。</div>
            <div>3. 本中心只做提示与引导，不会自动修改数据。</div>
          </div>
        </el-popover>
      </div>
      <el-button @click="$emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  issues: { type: Array, default: () => [] },
  /** 只读查看：不提供「定位到画布 / 打开成员编辑」——被查看的那棵树可能不是当前画布里的树 */
  readonly: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'refresh', 'locate-member', 'edit-member', 'ignore-issues'])

const severityFilter = ref('all')
const selectedSet = ref(new Set())

const issues = computed(() => props.issues ?? [])
const errorCount = computed(() => issues.value.filter(i => i.severity === 'error').length)
const warningCount = computed(() => issues.value.filter(i => i.severity !== 'error').length)

const filteredIssues = computed(() => {
  if (severityFilter.value === 'all') return issues.value
  return issues.value.filter(i => i.severity === severityFilter.value)
})

const groupedIssues = computed(() => {
  const map = new Map()
  for (const issue of filteredIssues.value) {
    if (!map.has(issue.code)) {
      map.set(issue.code, {
        code: issue.code,
        category: issue.category || 'other',
        severity: issue.severity || 'warning',
        items: [],
      })
    }
    map.get(issue.code).items.push(issue)
  }
  return [...map.values()].sort((a, b) => {
    const sa = a.severity === 'error' ? 0 : 1
    const sb = b.severity === 'error' ? 0 : 1
    if (sa !== sb) return sa - sb
    return a.code.localeCompare(b.code)
  })
})

const selectedIssueIds = computed(() => [...selectedSet.value])

watch(() => props.modelValue, (visible) => {
  if (!visible) selectedSet.value = new Set()
})

watch(issues, () => {
  const valid = new Set(issues.value.map(i => i.id))
  selectedSet.value = new Set([...selectedSet.value].filter(id => valid.has(id)))
})

function setSelected(issueId, checked) {
  const next = new Set(selectedSet.value)
  if (checked) next.add(issueId)
  else next.delete(issueId)
  selectedSet.value = next
}

function ignoreSelected() {
  if (!selectedIssueIds.value.length) return
  emit('ignore-issues', selectedIssueIds.value)
  selectedSet.value = new Set()
}

/** 成员名可能是空串（N1 本身就是「姓名为空」），此时给出带 id 的占位，便于对照定位 */
function memberLabel(issue) {
  const name = String(issue?.memberName ?? '').trim()
  if (name) return name
  if (issue?.memberId != null) return `成员 ${issue.memberId}（无名）`
  return '未知成员'
}

function groupLabel(group) {
  const categoryMap = {
    name: '成员信息',
    relationship: '关系数据',
    date: '日期字段',
    cycle: '循环冲突',
    other: '其他问题',
  }
  const category = categoryMap[group.category] || categoryMap.other
  const level = group.severity === 'error' ? '错误' : '警告'
  return `${group.code} · ${category} · ${level}`
}

const titleText = computed(() => {
  const parts = []
  if (errorCount.value) parts.push(`${errorCount.value} 个错误`)
  if (warningCount.value) parts.push(`${warningCount.value} 个警告`)
  if (!parts.length) parts.push('健康')
  return parts.join(' · ')
})
</script>

<style scoped>
.dvd-body {
  max-height: 560px;
  overflow-y: auto;
  padding-right: 4px;
}

.dvd-summary {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-bottom: 12px;
}

.dvd-summary-card {
  border-radius: 8px;
  padding: 10px 12px;
  border: 1px solid #e5e7eb;
  background: #fafafa;
}

.dvd-summary-card .label {
  color: #6b7280;
  font-size: 12px;
}

.dvd-summary-card .value {
  margin-top: 4px;
  font-size: 20px;
  font-weight: 700;
}

.dvd-summary-card--error { background: #fef2f2; border-color: #fecaca; }
.dvd-summary-card--warning { background: #fff7ed; border-color: #fed7aa; }

.dvd-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.dvd-toolbar-actions {
  display: flex;
  gap: 8px;
}

.dvd-group-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 600;
  padding: 8px 0 4px;
  border-bottom: 1px solid #eee;
  margin-bottom: 4px;
}
.dvd-group-title.error   { color: #c0392b; }
.dvd-group-title.warning { color: #b07d2a; }

.dvd-group-count {
  font-size: 12px;
  color: #6b7280;
}

.dvd-item {
  display: flex;
  gap: 10px;
  padding: 8px 8px;
  font-size: 13px;
  border-radius: 8px;
  border: 1px solid #f1f5f9;
  margin-bottom: 6px;
}
.dvd-item:hover { background: #f8fafc; }

.dvd-item.error { border-color: #fee2e2; }
.dvd-item.warning { border-color: #ffedd5; }

.dvd-check {
  padding-top: 2px;
}

.dvd-main {
  flex: 1;
}

.dvd-line1 {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.dvd-name {
  font-weight: 600;
}

.dvd-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
  font-size: 12px;
  padding: 1px 6px;
  border-radius: 999px;
  background: #eef2ff;
  color: #3730a3;
}

.dvd-msg {
  color: #374151;
}

.dvd-detail,
.dvd-suggestion {
  margin-top: 4px;
  color: #6b7280;
}

.dvd-actions {
  margin-top: 4px;
  display: flex;
  gap: 8px;
}

.dvd-footer-left {
  margin-right: auto;
}

.dvd-fix-tip {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
}
</style>
