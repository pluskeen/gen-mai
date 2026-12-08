<template>
  <div class="avatar-picker">
    <div class="avatar-picker-row">
      <el-avatar :size="46" :src="modelValue || ''">
        {{ nameHint?.charAt(0) || '?' }}
      </el-avatar>
      <div class="avatar-picker-actions">
        <el-button size="small" @click="open = true">选择预设</el-button>
        <el-button
          v-if="modelValue"
          size="small"
          link
          type="info"
          @click="clear"
        >
          清除（用首字）
        </el-button>
      </div>
    </div>

    <el-collapse v-model="advanced" class="avatar-picker-advanced">
      <el-collapse-item title="高级：自定义 URL" name="url">
        <el-input
          :model-value="modelValue"
          placeholder="头像图片 URL"
          clearable
          @update:model-value="emit('update:modelValue', $event || '')"
        />
      </el-collapse-item>
    </el-collapse>

    <el-dialog
      v-model="open"
      title="选择头像"
      width="520px"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
      @open="onOpen"
    >
      <div class="avatar-picker-filters">
        <el-radio-group v-model="styleId" size="small">
          <el-radio-button
            v-for="s in AVATAR_STYLES"
            :key="s.id"
            :value="s.id"
          >
            {{ s.label }}
          </el-radio-button>
        </el-radio-group>
        <div class="avatar-picker-chips">
          <el-radio-group v-model="genderFilter" size="small">
            <el-radio-button value="all">性别不限</el-radio-button>
            <el-radio-button :value="Gender.MALE">男</el-radio-button>
            <el-radio-button :value="Gender.FEMALE">女</el-radio-button>
          </el-radio-group>
          <el-radio-group v-model="ageFilter" size="small">
            <el-radio-button value="all">年龄不限</el-radio-button>
            <el-radio-button
              v-for="a in AVATAR_AGES"
              :key="a.id"
              :value="a.id"
            >
              {{ a.label }}
            </el-radio-button>
          </el-radio-group>
        </div>
      </div>

      <div v-if="filtered.length" class="avatar-picker-grid">
        <button
          v-for="item in filtered"
          :key="item.id"
          type="button"
          class="avatar-picker-cell"
          :class="{ 'is-selected': modelValue === item.src }"
          :title="item.id"
          @click="select(item.src)"
        >
          <img :src="item.src" :alt="item.id" width="64" height="64" />
        </button>
      </div>
      <el-empty v-else description="没有匹配的预设" :image-size="64" />

      <template #footer>
        <el-button @click="open = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { Gender } from '../../config/relationTypes'
import {
  AVATAR_AGES,
  AVATAR_STYLES,
  ageBandFromBirthDate,
  listAvatarPresets,
} from '../../domain/avatarPresets'

const props = defineProps({
  modelValue: { type: String, default: '' },
  gender: { type: String, default: '' },
  birthDate: { type: String, default: '' },
  nameHint: { type: String, default: '' },
})

const emit = defineEmits(['update:modelValue'])

const open = ref(false)
const advanced = ref([])
const styleId = ref(AVATAR_STYLES[0].id)
const genderFilter = ref('all')
const ageFilter = ref('all')

const filtered = computed(() =>
  listAvatarPresets({
    style: styleId.value,
    gender: genderFilter.value === 'all' ? null : genderFilter.value,
    age: ageFilter.value === 'all' ? null : ageFilter.value,
  }),
)

function onOpen() {
  genderFilter.value = props.gender || 'all'
  ageFilter.value = props.birthDate
    ? ageBandFromBirthDate(props.birthDate)
    : 'all'
  // 若当前已选某风格预设，打开时切到该风格
  const current = listAvatarPresets({}).find((p) => p.src === props.modelValue)
  if (current) styleId.value = current.style
}

function select(src) {
  emit('update:modelValue', src)
  open.value = false
}

function clear() {
  emit('update:modelValue', '')
}
</script>

<style scoped>
.avatar-picker {
  width: 100%;
}

.avatar-picker-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.avatar-picker-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.avatar-picker-advanced {
  margin-top: 8px;
  border: none;
}

.avatar-picker-advanced :deep(.el-collapse-item__header) {
  height: 32px;
  line-height: 32px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  border: none;
}

.avatar-picker-advanced :deep(.el-collapse-item__wrap) {
  border: none;
}

.avatar-picker-advanced :deep(.el-collapse-item__content) {
  padding-bottom: 4px;
}

.avatar-picker-filters {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
}

.avatar-picker-chips {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.avatar-picker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(68px, 1fr));
  gap: 8px;
  max-height: 320px;
  overflow-y: auto;
  padding: 2px;
}

.avatar-picker-cell {
  appearance: none;
  border: 2px solid transparent;
  border-radius: 50%;
  padding: 0;
  background: transparent;
  cursor: pointer;
  line-height: 0;
  overflow: hidden;
  width: 68px;
  height: 68px;
  justify-self: center;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.avatar-picker-cell img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 50%;
  display: block;
}

.avatar-picker-cell:hover {
  border-color: var(--el-color-primary-light-5);
}

.avatar-picker-cell.is-selected {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 2px var(--el-color-primary-light-7);
}
</style>
