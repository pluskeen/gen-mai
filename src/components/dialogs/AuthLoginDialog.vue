<template>
  <!-- 登录/注册对话框 -->
  <el-dialog
    :model-value="modelValue"
    title="云端同步 · 登录"
    width="360px"
    align-center
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="resetForm"
  >
    <el-tabs v-model="activeTab">
      <el-tab-pane label="登录" name="login" />
      <el-tab-pane label="注册" name="register" />
    </el-tabs>

    <el-form :model="form" style="margin-top:16px">
      <el-form-item label="邮箱">
        <el-input v-model="form.email" type="email" placeholder="your@email.com" autocomplete="email" />
      </el-form-item>
      <el-form-item label="密码">
        <el-input v-model="form.password" type="password" placeholder="至少 6 位" show-password autocomplete="current-password" />
      </el-form-item>
    </el-form>

    <!-- Turnstile 人机校验 -->
    <div ref="turnstileContainer" class="turnstile-wrap"></div>

    <div v-if="formError" class="form-error">{{ formError }}</div>
    <div v-if="formSuccess" class="form-success">{{ formSuccess }}</div>

    <!-- 注册时同意隐私政策 -->
    <div v-if="activeTab === 'register'" class="privacy-agree">
      <el-checkbox v-model="agreedPrivacy" />
      <span>我已阅读并同意
        <span class="privacy-link" @click="privacyVisible = true">隐私政策</span>
      </span>
    </div>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="activeTab === 'register' && !agreedPrivacy"
        @click="handleSubmit"
      >
        {{ activeTab === 'login' ? '登录' : '注册' }}
      </el-button>
    </template>
  </el-dialog>

  <!-- 隐私政策对话框 -->
  <PrivacyDialog v-model="privacyVisible" />
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { nextTick, reactive, ref, watch } from 'vue'
import { useTurnstile } from '../../composables/useTurnstile'
import { useAuthStore } from '../../stores/authStore'
import PrivacyDialog from './PrivacyDialog.vue'

const props = defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const authStore = useAuthStore()
const {
  turnstileContainer,
  mount: mountTurnstile,
  reset: resetTurnstile,
  remove: removeTurnstile,
  verify: verifyTurnstile,
} = useTurnstile()

const activeTab      = ref('login')
const submitting     = ref(false)
const formError      = ref('')
const formSuccess    = ref('')
const agreedPrivacy  = ref(false)
const privacyVisible = ref(false)
const form = reactive({ email: '', password: '' })

// 对话框打开时加载并挂载 Turnstile，关闭时销毁
watch(
  () => props.modelValue,
  async (visible) => {
    if (visible) {
      await nextTick()
      mountTurnstile()
    } else {
      removeTurnstile()
    }
  },
)

function resetForm() {
  form.email    = ''
  form.password = ''
  formError.value     = ''
  formSuccess.value   = ''
  submitting.value    = false
  agreedPrivacy.value = false
  activeTab.value     = 'login'
  resetTurnstile()
}

async function handleSubmit() {
  formError.value   = ''
  formSuccess.value = ''
  if (!form.email.trim() || !form.password.trim()) {
    formError.value = '请填写邮箱和密码'
    return
  }
  submitting.value = true
  try {
    await verifyTurnstile()
    if (activeTab.value === 'login') {
      await authStore.signIn(form.email.trim(), form.password)
      ElMessage.success('登录成功')
      emit('update:modelValue', false)
    } else {
      await authStore.signUp(form.email.trim(), form.password)
      formSuccess.value = '注册成功！请检查邮箱完成验证后再登录。'
      resetTurnstile()
    }
  } catch (e) {
    formError.value = e.message ?? '操作失败，请重试'
    resetTurnstile()
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.form-error   { color: #e74c3c; font-size: 13px; margin-top: 8px; }
.form-success { color: #4caf50; font-size: 13px; margin-top: 8px; }

.turnstile-wrap {
  margin-top: 14px;
  display: flex;
  justify-content: center;
}

.privacy-agree {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  margin-left: 10px;
  font-size: 13px;
  color: var(--gm-text-muted);
}
.privacy-link {
  color: var(--gm-relation);
  cursor: pointer;
  text-decoration: underline;
}
.privacy-link:hover {
  color: #4a8070;
}
</style>
