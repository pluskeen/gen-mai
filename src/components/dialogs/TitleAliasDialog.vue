<template>
  <el-dialog
    :model-value="modelValue"
    title="编辑关系别名"
    width="440px"
    align-center
    :close-on-click-modal="false"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <div v-if="viewerName && targetName" class="ta-pair">
      <span>{{ viewerName }}</span>
      <span class="ta-arrow">→</span>
      <span>{{ targetName }}</span>
    </div>

    <el-form label-width="88px" @submit.prevent>
      <el-form-item label="关系码">
        <code class="ta-code">{{ relationCode || '—' }}</code>
      </el-form-item>
      <el-form-item label="标准称谓">
        <span>{{ standardTitle || '（词库无词，可补空）' }}</span>
      </el-form-item>
      <el-form-item label="自定义别名">
        <el-input
          v-model="draft"
          maxlength="20"
          clearable
          placeholder="留空则恢复标准称谓"
          @keydown.enter.prevent="handleSave"
        />
        <p class="ta-hint">写入本谱后，凡属该关系的成员都显示此别名。</p>
      </el-form-item>
      <el-form-item v-if="recommendations.length" label="方言推荐">
        <div class="ta-recs">
          <div v-for="group in recommendations" :key="group.id" class="ta-rec-group">
            <span class="ta-rec-label">{{ group.label }}</span>
            <el-button
              v-for="title in group.titles"
              :key="`${group.id}-${title}`"
              size="small"
              @click="draft = title"
            >
              {{ title }}
            </el-button>
          </div>
        </div>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button v-if="hasExistingAlias" @click="handleClear">清除别名</el-button>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :disabled="!relationCode" @click="handleSave">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { useTreeStore } from '../../stores/treeStore'
import { getDialectRecommendations } from '../../utils/kinship/dialectRecommend.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  viewerName: { type: String, default: '' },
  targetName: { type: String, default: '' },
  relationCode: { type: String, default: '' },
  standardTitle: { type: String, default: '' },
  standardTitles: { type: Array, default: () => [] },
})

const emit = defineEmits(['update:modelValue'])

const treeStore = useTreeStore()
const draft = ref('')

const hasExistingAlias = computed(() => {
  const code = props.relationCode
  return !!(code && treeStore.titleAliases?.[code])
})

const recommendations = computed(() => {
  if (!props.relationCode) return []
  return getDialectRecommendations(props.relationCode, {
    standardTitles: props.standardTitles?.length
      ? props.standardTitles
      : (props.standardTitle ? [props.standardTitle] : []),
  })
})

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    const code = props.relationCode
    draft.value = (code && treeStore.titleAliases?.[code]) || ''
  },
)

function handleSave() {
  if (!props.relationCode) {
    ElMessage.warning('无法识别关系码')
    return
  }
  const label = draft.value.trim()
  treeStore.setTitleAlias(props.relationCode, label || null)
  ElMessage.success(label ? '已保存别名' : '已恢复标准称谓')
  emit('update:modelValue', false)
}

function handleClear() {
  if (!props.relationCode) return
  treeStore.clearTitleAlias(props.relationCode)
  draft.value = ''
  ElMessage.success('已清除别名')
  emit('update:modelValue', false)
}
</script>

<style scoped>
.ta-pair {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.ta-arrow {
  color: var(--el-text-color-secondary);
  font-weight: 400;
}
.ta-code {
  font-size: 13px;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
}
.ta-hint {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.4;
}
.ta-recs {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ta-rec-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.ta-rec-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  min-width: 36px;
}
</style>
