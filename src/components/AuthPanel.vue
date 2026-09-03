<template>
  <!-- 未登录：仅显示登录按钮 -->
  <div v-if="!authStore.isLoggedIn" class="auth-panel auth-panel--guest" @click="dialogVisible = true">
    <span class="cloud-icon">☁</span>
    <span>登录云同步</span>
  </div>

  <!-- 已登录：状态面板 -->
  <div v-else class="auth-panel auth-panel--user">
    <!-- 用户信息行 -->
    <div class="user-row">
      <span class="user-dot"></span>
      <span class="user-name" :title="authStore.userEmail">
        {{ authStore.nickname || shortEmail }}
      </span>
      <button class="icon-btn" title="账户设置" @click="settingsVisible = true">⚙</button>
      <button class="icon-btn logout-btn" title="退出登录" @click="handleSignOut">✕</button>
    </div>

    <!-- 同步状态行 -->
    <div class="sync-row">
      <span class="sync-dot" :class="syncDotClass"></span>
      <span class="sync-label">{{ syncLabel }}</span>
      <button
        class="sync-btn"
        :disabled="authStore.syncStatus === 'syncing'"
        @click="$emit('sync')"
        title="立即同步到云端"
      >
        <span :class="{ spinning: authStore.syncStatus === 'syncing' }">↑</span>
        同步
      </button>
    </div>
  </div>

  <!-- 登录/注册对话框 -->
  <el-dialog
    v-model="dialogVisible"
    title="云端同步 · 登录"
    width="360px"
    align-center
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
      <el-button @click="dialogVisible = false">取消</el-button>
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

  <!-- 账户设置对话框 -->
  <el-dialog
    v-model="settingsVisible"
    title="账户设置"
    width="360px"
    align-center
    @closed="resetSettings"
  >
    <el-tabs v-model="settingsTab">
      <el-tab-pane label="昵称" name="nickname" />
      <el-tab-pane label="修改密码" name="password" />
      <el-tab-pane label="注销账号" name="delete" />
    </el-tabs>

    <!-- 昵称 -->
    <el-form v-if="settingsTab === 'nickname'" style="margin-top:16px">
      <el-form-item label="邮箱">
        <el-input :value="authStore.userEmail" disabled />
      </el-form-item>
      <el-form-item label="昵称">
        <el-input v-model="settingsForm.nickname" placeholder="设置显示昵称" maxlength="20" show-word-limit />
      </el-form-item>
    </el-form>

    <!-- 修改密码 -->
    <el-form v-else-if="settingsTab === 'password'" style="margin-top:16px">
      <el-form-item label="新密码">
        <el-input v-model="settingsForm.newPassword" type="password" placeholder="至少 6 位" show-password />
      </el-form-item>
      <el-form-item label="确认密码">
        <el-input v-model="settingsForm.confirmPassword" type="password" placeholder="再次输入" show-password />
      </el-form-item>
    </el-form>

    <!-- 注销账号 -->
    <div v-else class="delete-account-panel">
      <p class="delete-warning">⚠️ 此操作将永久删除你的账号以及云端所有族谱数据，不可恢复。</p>
      <button class="delete-confirm-btn" :disabled="settingsSubmitting" @click="handleDeleteAccount">
        {{ settingsSubmitting ? '删除中…' : '确认注销账号' }}
      </button>
    </div>

    <div v-if="settingsError" class="form-error">{{ settingsError }}</div>

    <template #footer>
      <el-button @click="settingsVisible = false">取消</el-button>
      <el-button
        v-if="settingsTab !== 'delete'"
        type="primary"
        :loading="settingsSubmitting"
        @click="handleSettingsSave"
      >保存</el-button>
    </template>
  </el-dialog>

  <!-- 退出登录确认对话框 -->
  <el-dialog
    v-model="signOutDialogVisible"
    title="退出登录"
    width="320px"
    align-center
  >
    <el-checkbox v-model="signOutClearData">清除本地数据</el-checkbox>
    <template #footer>
      <el-button @click="signOutDialogVisible = false">取消</el-button>
      <el-button type="primary" @click="confirmSignOut">确认退出</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useAuthStore } from '../stores/authStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useTreeStore } from '../stores/treeStore'
import PrivacyDialog from './dialogs/PrivacyDialog.vue'

defineEmits(['sync'])

const authStore     = useAuthStore()
const treeListStore = useTreeListStore()
const treeStore   = useTreeStore()

// ── Turnstile ────────────────────────────────────────────────
const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? ''
const turnstileContainer = ref(null)
const turnstileToken     = ref('')
let   turnstileWidgetId  = null

function loadTurnstileScript() {
  if (document.getElementById('cf-turnstile-script')) return
  const s = document.createElement('script')
  s.id  = 'cf-turnstile-script'
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
  s.async = true
  document.head.appendChild(s)
}

function mountTurnstile() {
  if (!TURNSTILE_SITE_KEY || !turnstileContainer.value) return
  const doRender = () => {
    if (!window.turnstile) { setTimeout(doRender, 100); return }
    if (turnstileWidgetId !== null) return
    turnstileWidgetId = window.turnstile.render(turnstileContainer.value, {
      sitekey: TURNSTILE_SITE_KEY,
      theme: 'light',
      callback: (token) => { turnstileToken.value = token },
      'expired-callback': () => { turnstileToken.value = '' },
      'error-callback':   () => { turnstileToken.value = '' },
    })
  }
  doRender()
}

function resetTurnstile() {
  if (turnstileWidgetId !== null && window.turnstile) {
    window.turnstile.reset(turnstileWidgetId)
  }
  turnstileToken.value = ''
}

function removeTurnstile() {
  if (turnstileWidgetId !== null && window.turnstile) {
    window.turnstile.remove(turnstileWidgetId)
    turnstileWidgetId = null
  }
  turnstileToken.value = ''
}

async function verifyTurnstile() {
  if (!TURNSTILE_SITE_KEY) return // 未配置时跳过校验（开发环境）
  if (!turnstileToken.value) throw new Error('请完成人机验证')
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  const anonKey     = import.meta.env.VITE_SUPABASE_ANON_KEY
  const res = await fetch(`${supabaseUrl}/functions/v1/verify-turnstile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey },
    body: JSON.stringify({ token: turnstileToken.value }),
  })
  if (!res.ok) throw new Error('人机验证失败，请重试')
}

// 登录对话框
const dialogVisible  = ref(false)
const activeTab      = ref('login')
const submitting     = ref(false)
const formError      = ref('')
const formSuccess    = ref('')
const agreedPrivacy  = ref(false)
const privacyVisible = ref(false)
const form = reactive({ email: '', password: '' })

// 对话框打开时加载并挂载 Turnstile，关闭时销毁
watch(dialogVisible, async (visible) => {
  if (visible) {
    loadTurnstileScript()
    await nextTick()
    mountTurnstile()
  } else {
    removeTurnstile()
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
      dialogVisible.value = false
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

// 退出登录确认
const signOutDialogVisible = ref(false)
const signOutClearData = ref(false)

function handleSignOut() {
  signOutClearData.value = false
  signOutDialogVisible.value = true
}

async function confirmSignOut() {
  if (signOutClearData.value) {
    Object.keys(localStorage)
      .filter(k => k.startsWith('zu_pu_') || k === 'tree-list')
      .forEach(k => localStorage.removeItem(k))
    treeListStore.resetAll()
    treeStore.members.splice(0)
    treeStore.relationships.splice(0)
    treeStore.currentMember = null
    // 新建默认家谱，与首次进入行为一致
    const id = treeListStore.createTree('默认家谱')
    treeListStore.switchTree(id)
  }
  await authStore.signOut()
  signOutDialogVisible.value = false
  ElMessage.info('已退出登录')
}

// 账户设置
const settingsVisible    = ref(false)
const settingsTab        = ref('nickname')
const settingsSubmitting = ref(false)
const settingsError      = ref('')
const settingsForm = reactive({ nickname: '', newPassword: '', confirmPassword: '' })

function resetSettings() {
  settingsTab.value        = 'nickname'
  settingsError.value      = ''
  settingsSubmitting.value = false
  settingsForm.nickname        = authStore.nickname
  settingsForm.newPassword     = ''
  settingsForm.confirmPassword = ''
}

watch(() => authStore.nickname, (v) => { settingsForm.nickname = v }, { immediate: true })

async function handleSettingsSave() {
  settingsError.value = ''
  settingsSubmitting.value = true
  try {
    if (settingsTab.value === 'nickname') {
      await authStore.updateNickname(settingsForm.nickname)
      ElMessage.success('昵称已更新')
      settingsVisible.value = false
    } else {
      if (settingsForm.newPassword.length < 6) {
        settingsError.value = '密码至少 6 位'
        return
      }
      if (settingsForm.newPassword !== settingsForm.confirmPassword) {
        settingsError.value = '两次密码不一致'
        return
      }
      await authStore.updatePassword(settingsForm.newPassword)
      ElMessage.success('密码已修改')
      settingsVisible.value = false
    }
  } catch (e) {
    settingsError.value = e.message ?? '操作失败'
  } finally {
    settingsSubmitting.value = false
  }
}

async function handleDeleteAccount() {
  try {
    await ElMessageBox.confirm(
      '此操作将永久删除你的账号和云端所有族谱数据，且不可恢复。确认继续？',
      '注销账号',
      {
        confirmButtonText: '确认注销',
        cancelButtonText: '取消',
        type: 'error',
        confirmButtonClass: 'el-button--danger',
      }
    )
    settingsSubmitting.value = true
    await authStore.deleteAccount()
    settingsVisible.value = false
    ElMessage.success('账号已注销，数据已全部删除')
  } catch (e) {
    if (e !== 'cancel') {
      settingsError.value = e.message ?? '注销失败'
    }
  } finally {
    settingsSubmitting.value = false
  }
}

// 显示
const shortEmail = computed(() => {
  const e = authStore.userEmail
  const at = e.indexOf('@')
  return at > 10 ? e.slice(0, 8) + '…' + e.slice(at) : e
})

const syncDotClass = computed(() => ({
  'dot--idle':     authStore.syncStatus === 'idle',
  'dot--syncing':  authStore.syncStatus === 'syncing',
  'dot--success':  authStore.syncStatus === 'success',
  'dot--error':    authStore.syncStatus === 'error',
  'dot--conflict': authStore.syncStatus === 'conflict',
}))

const syncLabel = computed(() => {
  switch (authStore.syncStatus) {
    case 'syncing':  return '同步中…'
    case 'success':  return '已同步'
    case 'error':    return authStore.syncError ?? '同步失败'
    case 'conflict': return '云端有更新'
    default:         return authStore.lastSyncAt ? formatTime(authStore.lastSyncAt) : '未同步'
  }
})

function formatTime(d) {
  const now = new Date()
  const diff = Math.floor((now - d) / 1000)
  if (diff < 60)   return '刚刚同步'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分前`
  return `${Math.floor(diff / 3600)} 时前`
}
</script>

<style scoped>
/* 公共面板 */
.auth-panel {
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(200, 196, 188, 0.6);
  border-radius: 10px;
  box-shadow: var(--gm-shadow-sm);
  font-size: 12px;
  color: var(--gm-text-primary);
}

/* 未登录：单行按钮 */
.auth-panel--guest {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  cursor: pointer;
  transition: background 0.15s;
  white-space: nowrap;
}
.auth-panel--guest:hover { background: rgba(255,255,255,0.85); }
.cloud-icon { font-size: 15px; }

/* 已登录：两行 */
.auth-panel--user {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 160px;
}

.user-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.user-dot {
  width: 7px; height: 7px;
  border-radius: 50%;
  background: #4caf50;
  flex-shrink: 0;
}
.user-name {
  flex: 1;
  font-size: 12px;
  line-height: 1;
  color: var(--gm-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.icon-btn {
  background: none; border: none; cursor: pointer;
  font-size: 12px; color: var(--gm-text-muted);
  padding: 1px 3px; border-radius: 3px;
  transition: color 0.12s;
  line-height: 1;
}
.icon-btn:hover { color: var(--gm-text-primary); }
.logout-btn:hover { color: #c0392b !important; }

/* 同步行 */
.sync-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(200, 196, 188, 0.45);
}
.sync-dot {
  width: 7px; height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  transition: background 0.3s;
}
.dot--idle    { background: #bbb; }
.dot--syncing { background: #f39c12; animation: pulse 0.8s infinite alternate; }
.dot--success { background: #4caf50; }
.dot--error   { background: #e74c3c; }
.dot--conflict { background: #e67e22; animation: pulse 0.8s infinite alternate; }

@keyframes pulse { from { opacity:1; } to { opacity:0.4; } }

.sync-label {
  flex: 1;
  font-size: 11px;
  color: var(--gm-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sync-btn {
  background: none;
  border: 1px solid rgba(74, 124, 87, 0.4);
  border-radius: 5px;
  padding: 3px 8px;
  font-size: 11px;
  color: #4a7c57;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
  transition: background 0.12s;
}
.sync-btn:hover:not(:disabled) { background: rgba(74, 124, 87, 0.1); }
.sync-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.spinning {
  display: inline-block;
  animation: spin 0.7s linear infinite;
}
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

/* 表单提示 */
.form-error   { color: #e74c3c; font-size: 13px; margin-top: 8px; }
.form-success { color: #4caf50; font-size: 13px; margin-top: 8px; }

/* Turnstile 容器 */
.turnstile-wrap {
  margin-top: 14px;
  display: flex;
  justify-content: center;
}

/* 注册同意隐私政策 */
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

/* 注销账号面板 */
.delete-account-panel {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.delete-warning {
  font-size: 13px;
  color: #c0392b;
  line-height: 1.6;
  margin: 0;
  padding: 10px 12px;
  background: rgba(220,60,60,0.06);
  border-radius: 7px;
  border: 1px solid rgba(220,60,60,0.2);
}
.delete-confirm-btn {
  align-self: flex-start;
  padding: 7px 18px;
  background: #c0392b;
  color: #fff;
  border: none;
  border-radius: 7px;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.12s;
}
.delete-confirm-btn:hover:not(:disabled) { background: #962d22; }
.delete-confirm-btn:disabled { opacity: 0.6; cursor: not-allowed; }
</style>
