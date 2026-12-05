<template>
  <div class="corner-top-right">
    <div class="identity-row">
      <span class="label-text">查找</span>
      <div @keyup.enter="handleEnterSearch">
        <el-autocomplete
          v-model="searchName"
          :fetch-suggestions="queryMembers"
          placeholder="输入姓名，回车查找"
          size="small"
          style="width: 150px"
          clearable
          @select="handleSelect"
          @clear="emit('clear')"
        >
          <template #default="{ item }">
            <span>{{ item.label }}</span>
          </template>
        </el-autocomplete>
      </div>
      <el-button size="small" @click="advancedVisible = true">高级</el-button>
    </div>

    <AdvancedSearchDialog
      v-model="advancedVisible"
      :members="members"
      :relationships="relationships"
      :base-member="baseMember"
      @locate-member="handleAdvancedLocate"
    />
  </div>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { ref } from 'vue'
import { Gender, PARENT_FIRST_TYPES, RelationType } from '../../config/relationTypes'
import { formatDateWithLunar } from '../../utils/lunarDate'
import AdvancedSearchDialog from '../dialogs/AdvancedSearchDialog.vue'

const props = defineProps({
  members:       { type: Array, default: () => [] },
  relationships: { type: Array, default: () => [] },
  baseMember:    { type: Object, default: null },
})
const emit = defineEmits(['found', 'clear'])

const searchName = ref('')
const advancedVisible = ref(false)

const PARENT_TYPES = [RelationType.FATHER, RelationType.MOTHER]

function getParent(memberId) {
  // 方式1: 该成员的关系中有 father/mother 条目
  const direct = props.relationships.find(
    r => r.memberId === memberId && PARENT_TYPES.includes(r.relationType)
  )
  if (direct) {
    const p = props.members.find(m => m.id === direct.relatedId)
    if (p) return { name: p.name, role: direct.relationType === RelationType.FATHER ? '父' : '母' }
  }
  // 方式2: 其他成员以 son/daughter 等指向该成员（父节点的性别判断）
  const reverse = props.relationships.find(
    r => r.relatedId === memberId && PARENT_FIRST_TYPES.has(r.relationType)
  )
  if (reverse) {
    const p = props.members.find(m => m.id === reverse.memberId)
    if (p) return { name: p.name, role: p.gender === Gender.MALE ? '父' : '母' }
  }
  return null
}

function memberLabel(m) {
  const gender = m.gender === Gender.MALE ? '男' : '女'
  const birth = (m.birthDate || m.birthDateLunar)
    ? '·' + formatDateWithLunar(m.birthDate, { compact: true, lunarText: m.birthDateLunar })
    : ''
  const parent = getParent(m.id)
  const parentStr = parent ? ` ${parent.role}:${parent.name}` : ''
  return `${m.name} (${gender}${birth}${parentStr})`
}

function queryMembers(query, cb) {
  const q = query.trim()
  if (!q) { cb([]); return }
  const results = props.members
    .filter(m => m.name.includes(q))
    .map(m => ({ value: m.name, label: memberLabel(m), member: m }))
  cb(results)
}

function handleSelect(item) {
  emit('found', item.member)
}

function handleEnterSearch() {
  const q = searchName.value.trim()
  if (!q) return
  // 精确匹配优先
  const exactMatches = props.members.filter(m => m.name === q)
  if (exactMatches.length) {
    emit('found', exactMatches[0])
    return
  }
  // 模糊匹配
  const partialMatches = props.members.filter(m => m.name.includes(q))
  if (partialMatches.length === 1) {
    emit('found', partialMatches[0])
  } else if (partialMatches.length > 1) {
    ElMessage.info(`找到 ${partialMatches.length} 个结果，请从下拉列表选择`)
  } else {
    ElMessage.warning('未找到该成员')
  }
}

function handleAdvancedLocate(member) {
  if (!member) return
  emit('found', member)
}
</script>

<style scoped>
.corner-top-right {
  position: fixed;
  top: 20px;
  right: 20px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  z-index: 100;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  padding: 12px 16px;
  border-radius: 10px;
  box-shadow: var(--gm-shadow-sm);
  border: 1px solid rgba(200, 196, 188, 0.6);
}

.identity-row,
.title-toggle-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.label-text {
  font-size: 13px;
  color: var(--gm-text-muted);
  white-space: nowrap;
}
</style>
