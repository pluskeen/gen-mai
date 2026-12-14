<template>
  <!-- 登录/注册/找回密码对话框 -->
  <el-dialog
    :model-value="modelValue"
    :title="dialogTitle"
    width="360px"
    align-center
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="resetForm"
  >
    <el-tabs v-if="activeTab !== 'forgot'" v-model="activeTab">
      <el-tab-pane label="登录" name="login" />
      <el-tab-pane label="注册" name="register" />
    </el-tabs>

    <el-form :model="form" style="margin-top:16px" @submit.prevent="handleSubmit">
      <el-form-item label="邮箱">
        <el-input v-model="form.email" type="email" placeholder="your@email.com" autocomplete="email" />
      </el-form-item>
      <el-form-item v-if="activeTab !== 'forgot'" label="密码">
        <el-input
          v-model="form.password"
          type="password"
          placeholder="至少 6 位"
          show-password
          :autocomplete="activeTab === 'register' ? 'new-password' : 'current-password'"
          @keydown.enter="handleSubmit"
        />
      </el-form-item>
    </el-form>

    <!-- Turnstile 人机校验（找回密码不需要；未配置 Site Key 时整体隐藏） -->
    <div
      v-if="activeTab !== 'forgot' && turnstileEnabled"
      ref="turnstileContainer"
      class="turnstile-wrap"
    ></div>

    <div v-if="formError" class="form-error">{{ formError }}</div>
    <div v-if="formSuccess" class="form-success">{{ formSuccess }}</div>

    <button
      v-if="activeTab === 'login'"
      type="button"
      class="forgot-link"
      @click="activeTab = 'forgot'"
    >忘记密码？</button>

    <!-- 注册时同意隐私政策 -->
    <div v-if="activeTab === 'register'" class="privacy-agree">
      <el-checkbox v-model="agreedPrivacy" />
      <span>我已阅读并同意
        <span class="privacy-link" @click="privacyVisible = true">隐私政策</span>
      </span>
    </div>

    <template #footer>
      <el-button v-if="activeTab === 'forgot'" @click="activeTab = 'login'">返回登录</el-button>
      <el-button v-else @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="activeTab === 'register' && !agreedPrivacy"
        @click="handleSubmit"
      >
        {{ submitLabel }}
      </el-button>
    </template>
  </el-dialog>

  <!-- 隐私政策对话框 -->
  <PrivacyDialog v-model="privacyVisible" />
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useTurnstile } from '../../composables/useTurnstile'
import { useAuthStore } from '../../stores/authStore'
import PrivacyDialog from './PrivacyDialog.vue'

const props = defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const route = useRoute()
const authStore = useAuthStore()

/** 邀请页登录后必须留在 /invite/:token，勿跳走 */
function isInviteRoute() {
  return route.name === 'Invite' || String(route.path || '').startsWith('/invite/')
}
const {
  turnstileContainer,
  enabled: turnstileEnabled,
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

const dialogTitle = computed(() => {
  if (activeTab.value === 'forgot') return '找回密码'
  return '云端同步 · 登录'
})

const submitLabel = computed(() => {
  if (activeTab.value === 'forgot') return '发送重置邮件'
  return activeTab.value === 'login' ? '登录' : '注册'
})

watch(
  () => props.modelValue,
  async (visible) => {
    if (visible) {
      await nextTick()
      if (activeTab.value !== 'forgot') mountTurnstile()
    } else {
      removeTurnstile()
    }
  },
)

watch(activeTab, async (tab) => {
  formError.value = ''
  formSuccess.value = ''
  if (!props.modelValue) return
  if (tab === 'forgot') {
    removeTurnstile()
  } else {
    await nextTick()
    mountTurnstile()
  }
})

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
  if (!form.email.trim()) {
    formError.value = '请填写邮箱'
    return
  }
  if (activeTab.value !== 'forgot' && !form.password.trim()) {
    formError.value = '请填写邮箱和密码'
    return
  }
  submitting.value = true
  try {
    if (activeTab.value === 'forgot') {
      await authStore.requestPasswordReset(form.email.trim())
      formSuccess.value = '重置邮件已发送，请查收邮箱并按链接设置新密码。'
      return
    }
    await verifyTurnstile()
    if (activeTab.value === 'login') {
      await authStore.signIn(form.email.trim(), form.password)
      ElMessage.success('登录成功')
      // 邀请页：只关弹窗留在原地；其它页同样关弹窗（现有行为）
      emit('update:modelValue', false)
      if (isInviteRoute()) return
    } else {
      await authStore.signUp(form.email.trim(), form.password)
      form.email = ''
      form.password = ''
      resetTurnstile()
      activeTab.value = 'login'
      ElMessageBox.alert(
        '注册成功！请检查邮箱完成验证后再登录。',
        '提示',
        { confirmButtonText: '知道了', type: 'success' },
      ).catch(() => {})
    }
  } catch (e) {
    formError.value = e.message ?? '操作失败，请重试'
    if (activeTab.value !== 'forgot') resetTurnstile()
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

.forgot-link {
  display: block;
  margin: 8px 0 0 10px;
  padding: 0;
  border: none;
  background: none;
  font-size: 12px;
  color: var(--gm-relation, #5a8f7b);
  cursor: pointer;
  text-decoration: underline;
}
.forgot-link:hover { opacity: 0.85; }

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
