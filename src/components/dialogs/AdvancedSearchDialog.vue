<template>
  <el-drawer
    :model-value="modelValue"
    title="高级检索"
    direction="rtl"
    size="760px"
    :append-to-body="true"
    @update:model-value="handleVisibleChange"
  >
    <div class="as-layout">
      <el-alert
        v-if="!baseMember"
        type="info"
        :closable="false"
        show-icon
        title="未选中基准人：辈分筛选与关系远近排序将自动降级。"
        class="as-tip"
      />

      <el-form label-width="92px" class="as-form" size="small">
        <el-form-item label="姓名">
          <div class="as-inline">
            <el-input v-model="criteria.nameKeyword" clearable placeholder="输入姓名关键词" />
            <el-select v-model="criteria.nameMode" style="width: 120px">
              <el-option label="包含" value="contains" />
              <el-option label="前缀" value="prefix" />
              <el-option label="精确" value="exact" />
            </el-select>
          </div>
        </el-form-item>

        <el-form-item label="组合规则">
          <el-segmented
            v-model="criteria.logic"
            :options="[
              { label: 'AND', value: 'and' },
              { label: 'OR', value: 'or' },
            ]"
          />
        </el-form-item>

        <el-form-item label="辈分范围">
          <div class="as-inline">
            <el-input-number
              v-model="criteria.generationMin"
              :disabled="!baseMember"
              :step="1"
              :controls="false"
              placeholder="最小"
            />
            <span class="as-sep">到</span>
            <el-input-number
              v-model="criteria.generationMax"
              :disabled="!baseMember"
              :step="1"
              :controls="false"
              placeholder="最大"
            />
          </div>
        </el-form-item>

        <el-form-item label="出生年份">
          <div class="as-inline as-inline-wrap">
            <el-input-number
              v-model="criteria.birthYearStart"
              :step="1"
              :controls="false"
              placeholder="起始"
            />
            <span class="as-sep">到</span>
            <el-input-number
              v-model="criteria.birthYearEnd"
              :step="1"
              :controls="false"
              placeholder="结束"
            />
            <el-checkbox v-model="criteria.includeUnknownBirthYear">包含无出生年份</el-checkbox>
          </div>
        </el-form-item>

        <el-form-item label="关系类型">
          <el-select
            v-model="criteria.relationTypes"
            multiple
            collapse-tags
            collapse-tags-tooltip
            clearable
            placeholder="选择关系类型"
            style="width: 100%"
          >
            <el-option
              v-for="item in relationTypeOptions"
              :key="item.value"
              :label="item.label + ' (' + item.value + ')'"
              :value="item.value"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="婚姻名分">
          <el-select
            v-model="criteria.unionKinds"
            multiple
            collapse-tags
            collapse-tags-tooltip
            clearable
            placeholder="正室 / 继室 / 侧室 / 平妻 / 入赘 / 伴侣…"
            style="width: 100%"
          >
            <el-option
              v-for="item in unionKindOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="出身">
          <el-select
            v-model="criteria.origins"
            multiple
            clearable
            placeholder="庶出 / 非婚生"
            style="width: 100%"
          >
            <el-option
              v-for="item in originOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="排序">
          <div class="as-inline">
            <el-select v-model="criteria.sortBy" style="width: 160px">
              <el-option label="姓名" value="name" />
              <el-option label="出生年份" value="birthYear" />
              <el-option label="关系远近" value="distance" :disabled="!baseMember" />
            </el-select>
            <el-select v-model="criteria.sortOrder" style="width: 120px">
              <el-option label="升序" value="asc" />
              <el-option label="降序" value="desc" />
            </el-select>
            <el-button @click="resetCriteria">重置条件</el-button>
          </div>
        </el-form-item>
      </el-form>

      <div class="as-template-row">
        <el-input v-model="templateName" placeholder="模板名称" clearable />
        <el-button type="primary" @click="saveTemplate">保存模板</el-button>
      </div>

      <div v-if="templates.length" class="as-chip-list">
        <span class="as-chip-title">模板</span>
        <el-tag
          v-for="item in templates"
          :key="item.id"
          class="as-chip"
          closable
          @click="applyTemplate(item)"
          @close="removeTemplate(item.id)"
        >
          {{ item.name }}
        </el-tag>
      </div>

      <div v-if="recentFilters.length" class="as-chip-list">
        <span class="as-chip-title">最近使用</span>
        <el-tag
          v-for="item in recentFilters"
          :key="item.id"
          class="as-chip"
          effect="plain"
          @click="applyRecent(item)"
        >
          {{ item.label }}
        </el-tag>
      </div>

      <div class="as-result-meta">
        <span>命中 {{ result.total }} 人</span>
        <span>耗时 {{ result.durationMs }} ms</span>
      </div>

      <el-alert
        v-for="(warning, idx) in result.warnings"
        :key="idx"
        class="as-warning"
        type="warning"
        :closable="false"
        :title="warning"
        show-icon
      />

      <div class="as-actions">
        <el-button @click="exportCsv(false)">导出全部结果</el-button>
        <el-button type="primary" plain @click="exportCsv(true)">导出已选结果</el-button>
      </div>

      <el-table
        :data="result.results"
        size="small"
        max-height="360"
        @selection-change="onSelectionChange"
      >
        <el-table-column type="selection" width="44" />
        <el-table-column label="姓名" prop="name" min-width="90" />
        <el-table-column label="性别" width="64" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="row.gender === 'male' ? 'primary' : 'danger'">
              {{ row.gender === 'male' ? '男' : '女' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="出生年份" width="92">
          <template #default="{ row }">{{ row.birthYear ?? '—' }}</template>
        </el-table-column>
        <el-table-column label="辈分" width="72">
          <template #default="{ row }">{{ row.generation ?? '—' }}</template>
        </el-table-column>
        <el-table-column label="关系远近" width="84">
          <template #default="{ row }">{{ row.distance ?? '—' }}</template>
        </el-table-column>
        <el-table-column label="命中原因" min-width="140">
          <template #default="{ row }">{{ row.matchedReasons.join('、') || '无条件（全量）' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="84" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="locateMember(row)">定位</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </el-drawer>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed, reactive, ref, watch } from 'vue'
import {
    DEFAULT_ADVANCED_SEARCH_CRITERIA,
    ORIGIN_OPTIONS,
    RELATION_TYPE_OPTIONS,
    UNION_KIND_OPTIONS,
    runAdvancedMemberSearch,
    summarizeCriteria,
} from '../../utils/advancedSearch'

const TEMPLATE_KEY = 'zu_pu_advanced_search_templates'
const RECENT_KEY = 'zu_pu_advanced_search_recent'
const MAX_RECENT = 8

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  members: { type: Array, default: () => [] },
  relationships: { type: Array, default: () => [] },
  baseMember: { type: Object, default: null },
})

const emit = defineEmits(['update:modelValue', 'locate-member'])

const criteria = reactive({ ...DEFAULT_ADVANCED_SEARCH_CRITERIA })
const relationTypeOptions = RELATION_TYPE_OPTIONS
const unionKindOptions = UNION_KIND_OPTIONS
const originOptions = ORIGIN_OPTIONS
const selectedRows = ref([])
const templateName = ref('')
const templates = ref([])
const recentFilters = ref([])

function cloneCriteria() {
  return JSON.parse(JSON.stringify(criteria))
}

function loadSavedData() {
  try {
    const rawTemplate = localStorage.getItem(TEMPLATE_KEY)
    templates.value = rawTemplate ? JSON.parse(rawTemplate) : []
  } catch {
    templates.value = []
  }

  try {
    const rawRecent = localStorage.getItem(RECENT_KEY)
    recentFilters.value = rawRecent ? JSON.parse(rawRecent) : []
  } catch {
    recentFilters.value = []
  }
}

function persistTemplates() {
  localStorage.setItem(TEMPLATE_KEY, JSON.stringify(templates.value))
}

function persistRecent() {
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentFilters.value))
}

const result = computed(() => runAdvancedMemberSearch({
  members: props.members,
  relationships: props.relationships,
  baseMemberId: props.baseMember?.id ?? null,
  criteria,
}))

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    loadSavedData()
    selectedRows.value = []
  }
)

function handleVisibleChange(visible) {
  if (!visible) recordRecent()
  emit('update:modelValue', visible)
}

function resetCriteria() {
  Object.assign(criteria, DEFAULT_ADVANCED_SEARCH_CRITERIA)
}

function buildCriteriaLabel(c) {
  const parts = []
  if (c.nameKeyword) parts.push(`姓名:${c.nameKeyword}`)
  if (c.birthYearStart != null || c.birthYearEnd != null) parts.push(`年份:${c.birthYearStart ?? '*'}-${c.birthYearEnd ?? '*'}`)
  if (c.relationTypes?.length) parts.push(`关系:${c.relationTypes.length}`)
  if (c.generationMin != null || c.generationMax != null) parts.push(`辈分:${c.generationMin ?? '*'}~${c.generationMax ?? '*'}`)
  return parts.length ? parts.join(' | ') : '无条件检索'
}

function recordRecent() {
  const snapshot = cloneCriteria()
  const signature = summarizeCriteria(snapshot)
  const filtered = recentFilters.value.filter(item => item.signature !== signature)
  const entry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    signature,
    criteria: snapshot,
    label: buildCriteriaLabel(snapshot),
    usedAt: new Date().toISOString(),
  }
  recentFilters.value = [entry, ...filtered].slice(0, MAX_RECENT)
  persistRecent()
}

function saveTemplate() {
  const name = templateName.value.trim()
  if (!name) {
    ElMessage.warning('请输入模板名称')
    return
  }
  const entry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    criteria: cloneCriteria(),
    createdAt: new Date().toISOString(),
  }
  templates.value.unshift(entry)
  templateName.value = ''
  persistTemplates()
  ElMessage.success('模板已保存')
}

function applyTemplate(item) {
  Object.assign(criteria, DEFAULT_ADVANCED_SEARCH_CRITERIA, item.criteria ?? {})
  ElMessage.success(`已应用模板：${item.name}`)
}

function removeTemplate(id) {
  templates.value = templates.value.filter(item => item.id !== id)
  persistTemplates()
}

function applyRecent(item) {
  Object.assign(criteria, DEFAULT_ADVANCED_SEARCH_CRITERIA, item.criteria ?? {})
}

function onSelectionChange(rows) {
  selectedRows.value = rows
}

function locateMember(row) {
  recordRecent()
  emit('locate-member', row)
}

function toCsvRows(onlySelected) {
  const source = onlySelected ? selectedRows.value : result.value.results
  return source.map(row => ({
    memberId: row.id,
    name: row.name ?? '',
    gender: row.gender ?? '',
    birthDate: row.birthDate ?? '',
    birthYear: row.birthYear ?? '',
    generation: row.generation ?? '',
    distance: row.distance ?? '',
    matchedReasons: row.matchedReasons.join('|'),
    sortKey: criteria.sortBy === 'name'
      ? row.name ?? ''
      : (criteria.sortBy === 'birthYear' ? (row.birthYear ?? '') : (row.distance ?? '')),
  }))
}

function exportCsv(onlySelected) {
  const rows = toCsvRows(onlySelected)
  if (!rows.length) {
    ElMessage.warning(onlySelected ? '请先选择结果项' : '暂无可导出的结果')
    return
  }

  const headers = ['memberId', 'name', 'gender', 'birthDate', 'birthYear', 'generation', 'distance', 'matchedReasons', 'sortKey']
  const lines = [headers.join(',')]
  for (const row of rows) {
    const line = headers
      .map((key) => String(row[key] ?? '').replaceAll('"', '""'))
      .map(v => `"${v}"`)
      .join(',')
    lines.push(line)
  }

  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `advanced-search-${Date.now()}.csv`
  a.click()
  URL.revokeObjectURL(url)
  ElMessage.success('导出完成')
}
</script>

<style scoped>
.as-layout {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.as-tip,
.as-warning {
  margin-bottom: 2px;
}

.as-form {
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
  padding: 12px 12px 2px;
}

.as-inline {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
}

.as-inline-wrap {
  flex-wrap: wrap;
}

.as-sep {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.as-template-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
}

.as-chip-list {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.as-chip-title {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.as-chip {
  cursor: pointer;
}

.as-result-meta {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.as-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
