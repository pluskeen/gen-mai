<template>
  <el-dialog
    :model-value="modelValue"
    title="设置新密码"
    width="360px"
    align-center
    :close-on-click-modal="false"
    :show-close="false"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <p class="recovery-tip">你已通过邮件验证，请设置新密码后继续使用。</p>
    <el-form style="margin-top:12px">
      <el-form-item label="新密码">
        <el-input
          v-model="password"
          type="password"
          placeholder="至少 6 位"
          show-password
          autocomplete="new-password"
        />
      </el-form-item>
      <el-form-item label="确认密码">
        <el-input
          v-model="confirm"
          type="password"
          placeholder="再次输入"
          show-password
          autocomplete="new-password"
          @keydown.enter="handleSave"
        />
      </el-form-item>
    </el-form>
    <div v-if="error" class="form-error">{{ error }}</div>
    <template #footer>
      <el-button type="primary" :loading="submitting" @click="handleSave">保存新密码</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'

defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const authStore = useAuthStore()
const password = ref('')
const confirm = ref('')
const error = ref('')
const submitting = ref(false)

async function handleSave() {
  error.value = ''
  if (password.value.length < 6) {
    error.value = '密码至少 6 位'
    return
  }
  if (password.value !== confirm.value) {
    error.value = '两次密码不一致'
    return
  }
  submitting.value = true
  try {
    await authStore.updatePassword(password.value)
    ElMessage.success('密码已更新，已自动登录')
    emit('update:modelValue', false)
  } catch (e) {
    error.value = e.message ?? '设置失败'
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.recovery-tip {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--gm-text-muted, #666);
}
.form-error { color: #e74c3c; font-size: 13px; margin-top: 8px; }
</style>
