<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="v => emit('update:modelValue', v)"
    title="导出海报"
    width="340px"
    align-center
  >
    <div class="poster-dialog-body">
      <p class="poster-hint">
        当前画布样式将原样导出，海报效果建议先切到「海报族谱」。
      </p>
      <div class="poster-config-row">
        <span class="poster-cfg-label">分辨率</span>
        <el-radio-group v-model="resolution" size="small">
          <el-radio-button value="2x">高清</el-radio-button>
          <el-radio-button value="3x">超清</el-radio-button>
        </el-radio-group>
      </div>
      <el-checkbox v-model="hideAvatars">隐藏头像（用姓名首字代替）</el-checkbox>
    </div>
    <template #footer>
      <el-button @click="emit('update:modelValue', false)" :disabled="exporting">取消</el-button>
      <el-button type="primary" :loading="exporting" @click="handleConfirm">
        {{ exporting ? '生成中…' : '导出' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, watch } from 'vue'

const props = defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue', 'confirm'])

const resolution = ref('2x')
const hideAvatars = ref(false)
const exporting  = ref(false)

watch(() => props.modelValue, visible => {
  if (!visible) return
  resolution.value  = '2x'
  hideAvatars.value = false
  exporting.value   = false
})

function handleConfirm() {
  exporting.value = true
  emit('confirm', {
    resolution:  resolution.value,
    hideAvatars: hideAvatars.value,
    done: () => {
      exporting.value = false
      emit('update:modelValue', false)
    },
  })
}
</script>

<style scoped>
.poster-dialog-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.poster-hint {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(200, 196, 188, 0.7);
  background: rgba(249, 244, 234, 0.9);
  color: var(--gm-text-secondary, #5c574f);
  font-size: 12px;
  line-height: 1.55;
}
.poster-config-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.poster-cfg-label {
  font-size: 12px;
  color: var(--gm-text-muted);
  min-width: 48px;
}
</style>
