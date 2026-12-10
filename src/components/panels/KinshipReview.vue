<template>
  <el-drawer
    :model-value="modelValue"
    header-class="kr-drawer-header"
    title=""
    direction="rtl"
    size="720px"
    :append-to-body="true"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template #header>
      <div class="kr-header">
        <span class="kr-title">称呼查询</span>
        <span v-if="currentMember" class="kr-subtitle">
          基准人：{{ currentMember.name }}
          <el-tag size="small" :type="currentMember.gender === Gender.MALE ? 'primary' : 'danger'" style="margin-left:6px">
            {{ currentMember.gender === Gender.MALE ? '男' : '女' }}
          </el-tag>
        </span>
      </div>
    </template>

    <template v-if="currentMember">
      <!-- 搜索框 -->
      <el-input
        v-model="searchText"
        placeholder="按姓名筛选…"
        clearable
        style="margin-bottom:12px"
      />

      <!-- 可达成员表 -->
      <div class="kr-section-label">可推导称呼（{{ reachable.length }}）</div>
      <el-table :data="reachableFiltered" size="small" style="width:100%" max-height="480">
        <el-table-column label="姓名" prop="name" width="80" />
        <el-table-column label="性别" width="52" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="row.gender === Gender.MALE ? 'primary' : 'danger'">
              {{ row.gender === Gender.MALE ? '男' : '女' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="出生日期" min-width="168">
          <template #default="{ row }">
            <span class="kr-path">{{ row.birthDate || row.birthDateLunar ? formatDateWithLunar(row.birthDate, { compact: true, lunarText: row.birthDateLunar }) : '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="称呼" prop="title" width="80">
          <template #default="{ row }">
            <div class="kr-title-cell">
              <div v-for="(t, i) in row.title.split(' / ')" :key="i">{{ t }}</div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="标签" min-width="96">
          <template #default="{ row }">
            <div class="kr-tags">
              <el-tag
                v-for="t in row.tags"
                :key="t.text"
                size="small"
                :type="t.sensitive ? 'warning' : 'info'"
                effect="plain"
              >{{ t.text }}</el-tag>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="推导路径" prop="pathText" width="130">
          <template #default="{ row }">
            <span class="kr-path">{{ row.pathText }}</span>
          </template>
        </el-table-column>
        <el-table-column label="推导结果" prop="relationshipResultText" width="100">
          <template #default="{ row }">
            <div class="kr-path">
              <div v-for="(t, i) in (row.relationshipResultText || '').split(' / ')" :key="i">{{ t }}</div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="修正说明" prop="fixSummary" min-width="120">
          <template #default="{ row }">
            <span class="kr-path">{{ row.fixSummary }}</span>
          </template>
        </el-table-column>
        <el-table-column label="别名" width="72" align="center" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="row.relationCode"
              link
              type="primary"
              size="small"
              @click="openAliasDialog(row)"
            >
              {{ row.hasAlias ? '已改' : '改' }}
            </el-button>
            <span v-else class="kr-path">—</span>
          </template>
        </el-table-column>
      </el-table>

      <TitleAliasDialog
        v-model="aliasDialogVisible"
        :viewer-name="currentMember?.name ?? ''"
        :target-name="aliasTarget?.name ?? ''"
        :relation-code="aliasTarget?.relationCode ?? ''"
        :standard-title="aliasTarget?.standardTitle ?? ''"
        :standard-titles="aliasTarget?.standardTitles ?? []"
      />

      <!-- 不可达成员 -->
      <template v-if="unreachableFiltered.length">
        <div class="kr-section-label kr-section-label--warn" style="margin-top:16px">
          未连通（{{ unreachable.length }}）
        </div>
        <el-table :data="unreachableFiltered" size="small" style="width:100%" max-height="200">
          <el-table-column label="姓名" prop="name" width="80" />
          <el-table-column label="性别" width="60" align="center">
            <template #default="{ row }">
              <el-tag size="small" :type="row.gender === Gender.MALE ? 'primary' : 'danger'">
                {{ row.gender === Gender.MALE ? '男' : '女' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="出生日期" min-width="168">
            <template #default="{ row }">
              <span class="kr-path">{{ row.birthDate || row.birthDateLunar ? formatDateWithLunar(row.birthDate, { compact: true, lunarText: row.birthDateLunar }) : '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="原因" prop="unreachableReason" min-width="180">
            <template #default="{ row }">
              <span class="kr-path">{{ row.unreachableReason ?? '—' }}</span>
            </template>
          </el-table-column>
        </el-table>
      </template>
    </template>

    <div v-else class="kr-empty">请先在族谱中选中一个成员</div>
  </el-drawer>
</template>

<script setup>
import { computed, ref } from 'vue'
import TitleAliasDialog from '../dialogs/TitleAliasDialog.vue'
import { Gender } from '../../config/relationTypes'
import { useTreeStore } from '../../stores/treeStore'
import { calcAllTitles } from '../../utils/kinship/index.js'
import { formatDateWithLunar } from '../../utils/lunarDate'

defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const treeStore = useTreeStore()
const searchText  = ref('')
const aliasDialogVisible = ref(false)
const aliasTarget = ref(null)

const currentMember = computed(() => treeStore.currentMember)

const allTitles = computed(() => {
  if (!currentMember.value) return new Map()
  return calcAllTitles(
    currentMember.value.id,
    treeStore.members,
    treeStore.relationships,
    treeStore.titleAliases,
  )
})

const reachable = computed(() =>
  treeStore.members
    .filter(m => m.id !== currentMember.value?.id && allTitles.value.get(m.id)?.title != null)
    .map(m => {
      const r = allTitles.value.get(m.id)
      const code = r.relationCode ?? null
      const standardTitles = Array.isArray(r.finalResults) ? r.finalResults : []
      return {
        ...m,
        title:                  r.title,
        pathText:               r.pathText,
        relationshipResultText: r.relationshipResultText,
        fixSummary:             r.fixSummary,
        tags:                   r.tags ?? [],
        relationCode:           code,
        standardTitles,
        standardTitle:          standardTitles[0] ?? '',
        hasAlias:               !!(code && treeStore.titleAliases?.[code]),
      }
    })
    .sort((a, b) => (a.pathText?.length ?? 0) - (b.pathText?.length ?? 0)),
)

function openAliasDialog(row) {
  if (!row?.relationCode) return
  aliasTarget.value = {
    name: row.name,
    relationCode: row.relationCode,
    standardTitle: row.standardTitle,
    standardTitles: row.standardTitles,
  }
  aliasDialogVisible.value = true
}

const unreachable = computed(() =>
  treeStore.members
    .filter(m => m.id !== currentMember.value?.id && allTitles.value.get(m.id)?.title == null)
    .map(m => ({
      ...m,
      unreachableReason: allTitles.value.get(m.id)?.unreachableReason ?? null,
    }))
)

const reachableFiltered = computed(() => {
  const q = searchText.value.trim()
  return q ? reachable.value.filter(r => r.name?.includes(q)) : reachable.value
})

const unreachableFiltered = computed(() => {
  const q = searchText.value.trim()
  return q ? unreachable.value.filter(r => r.name?.includes(q)) : unreachable.value
})
</script>

<style scoped>
.kr-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.kr-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.kr-subtitle {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  display: flex;
  align-items: center;
}
.kr-section-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  margin-bottom: 6px;
  padding-left: 2px;
}
.kr-section-label--warn {
  color: var(--el-color-warning);
}
.kr-title-cell {
  font-weight: 600;
  color: var(--el-color-primary);
}
.kr-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.kr-path {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  word-break: break-all;
}
.kr-empty {
  text-align: center;
  color: var(--el-text-color-placeholder);
  margin-top: 60px;
  font-size: 14px;
}
</style>
