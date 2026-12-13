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
        <el-table-column label="出生日期" min-width="120">
          <template #default="{ row }">
            <div v-if="row.birthDate || row.birthDateLunar" class="kr-birth">
              <div>{{ row.birthDate || '—' }}</div>
              <div class="kr-path">{{ lunarLine(row) }}</div>
            </div>
            <span v-else class="kr-path">—</span>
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
        <el-table-column label="推导" width="62" align="center" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openDerivation(row)">
              查看
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <KinshipDerivationDialog
        v-model="derivationVisible"
        :base-name="currentMember?.name ?? ''"
        :entry="derivationTarget"
        :member-name-map="memberNameMap"
      />

      <TitleAliasDialog
        v-model="aliasDialogVisible"
        :viewer-name="currentMember?.name ?? ''"
        :target-name="aliasTarget?.name ?? ''"
        :relation-code="aliasTarget?.relationCode ?? ''"
        :standard-title="aliasTarget?.standardTitle ?? ''"
        :standard-titles="aliasTarget?.standardTitles ?? []"
      />

      <!-- 无通行叫法 -->
      <template v-if="noTitleFiltered.length">
        <div class="kr-section-label" style="margin-top:16px">
          无通行叫法（{{ noTitle.length }}）
        </div>
        <div class="kr-hint">关系算得出来，但这类亲属没有约定俗成的称谓，可自行起别名。</div>
        <el-table :data="noTitleFiltered" size="small" style="width:100%" max-height="200">
          <el-table-column label="姓名" prop="name" width="80" />
          <el-table-column label="性别" width="60" align="center">
            <template #default="{ row }">
              <el-tag size="small" :type="row.gender === Gender.MALE ? 'primary' : 'danger'">
                {{ row.gender === Gender.MALE ? '男' : '女' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="出生日期" min-width="120">
            <template #default="{ row }">
              <div v-if="row.birthDate || row.birthDateLunar" class="kr-birth">
                <div>{{ row.birthDate || '—' }}</div>
                <div class="kr-path">{{ lunarLine(row) }}</div>
              </div>
              <span v-else class="kr-path">—</span>
            </template>
          </el-table-column>
        </el-table>
      </template>

      <!-- 路径走不通 -->
      <template v-if="noPathFiltered.length">
        <div class="kr-section-label kr-section-label--warn" style="margin-top:16px">
          路径走不通（{{ noPath.length }}）
        </div>
        <div class="kr-hint">图里找不到连到本人的亲属链，通常是缺了中间一代或关系未录入。</div>
        <el-table :data="noPathFiltered" size="small" style="width:100%" max-height="200">
          <el-table-column label="姓名" prop="name" width="80" />
          <el-table-column label="性别" width="60" align="center">
            <template #default="{ row }">
              <el-tag size="small" :type="row.gender === Gender.MALE ? 'primary' : 'danger'">
                {{ row.gender === Gender.MALE ? '男' : '女' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="出生日期" min-width="120">
            <template #default="{ row }">
              <div v-if="row.birthDate || row.birthDateLunar" class="kr-birth">
                <div>{{ row.birthDate || '—' }}</div>
                <div class="kr-path">{{ lunarLine(row) }}</div>
              </div>
              <span v-else class="kr-path">—</span>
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
import KinshipDerivationDialog from '../dialogs/KinshipDerivationDialog.vue'
import TitleAliasDialog from '../dialogs/TitleAliasDialog.vue'
import { Gender } from '../../config/relationTypes'
import { useTreeStore } from '../../stores/treeStore'
import { calcAllTitles } from '../../utils/kinship/index.js'
import { formatLunarOnly } from '../../utils/lunarDate'

function lunarLine(row) {
  const text = formatLunarOnly(row.birthDate, row.birthDateLunar)
  if (!text) return '—'
  return text.replace(/^农历/, '') || '—'
}

defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const treeStore = useTreeStore()
const searchText  = ref('')
const aliasDialogVisible = ref(false)
const aliasTarget = ref(null)
const derivationVisible = ref(false)
const derivationTarget = ref(null)

const currentMember = computed(() => treeStore.currentMember)

/** Map<id, name>：让推导图把路径中段解析成人名 */
const memberNameMap = computed(() => {
  const map = new Map()
  for (const m of treeStore.members) map.set(m.id, m.name ?? '')
  return map
})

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
        rank:                   r.rank ?? null,
        debug:                  r.debug ?? null,
        standardTitles,
        standardTitle:          standardTitles[0] ?? '',
        hasAlias:               !!(code && treeStore.titleAliases?.[code]),
      }
    })
    // 血缘越近（路径越短）越靠前，取代被移出表格的「推导路径」列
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

function openDerivation(row) {
  if (!row) return
  derivationTarget.value = row
  derivationVisible.value = true
}

// 无法给出称呼的成员分两种性质，混在一起会让人以为都是系统故障：
// - 路径走不通：图里连不到本人（关系本身不成立）
// - 无通行叫法：关系算得出来，但语言里没有对应称谓（如养父的弟媳的伴侣）
const NO_PATH_HINT = '关系路径走不通'
const noPath = computed(() =>
  treeStore.members
    .filter(m => m.id !== currentMember.value?.id && allTitles.value.get(m.id)?.title == null)
    .filter(m => (allTitles.value.get(m.id)?.unreachableReason ?? '').includes(NO_PATH_HINT))
    .map(m => ({
      ...m,
      unreachableReason: allTitles.value.get(m.id)?.unreachableReason ?? null,
    }))
)

const noTitle = computed(() =>
  treeStore.members
    .filter(m => m.id !== currentMember.value?.id && allTitles.value.get(m.id)?.title == null)
    .filter(m => !(allTitles.value.get(m.id)?.unreachableReason ?? '').includes(NO_PATH_HINT))
    .map(m => ({
      ...m,
      unreachableReason: allTitles.value.get(m.id)?.unreachableReason ?? '这类关系没有通行的称呼',
    }))
)

const reachableFiltered = computed(() => {
  const q = searchText.value.trim()
  return q ? reachable.value.filter(r => r.name?.includes(q)) : reachable.value
})

const noTitleFiltered = computed(() => {
  const q = searchText.value.trim()
  return q ? noTitle.value.filter(r => r.name?.includes(q)) : noTitle.value
})

const noPathFiltered = computed(() => {
  const q = searchText.value.trim()
  return q ? noPath.value.filter(r => r.name?.includes(q)) : noPath.value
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
.kr-hint {
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-placeholder);
  margin-bottom: 6px;
  padding-left: 2px;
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
.kr-birth {
  font-size: 12px;
  line-height: 1.35;
  color: var(--el-text-color-regular);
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
