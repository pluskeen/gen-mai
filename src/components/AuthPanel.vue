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
      <button class="icon-btn logout-btn" title="退出登录" @click="signOutDialogVisible = true">✕</button>
    </div>

    <!-- 同步状态行 -->
    <div class="sync-row">
      <span class="sync-dot" :class="syncDotClass"></span>
      <span class="sync-label">{{ syncLabel }}</span>
      <button
        class="sync-btn"
        :disabled="authStore.syncStatus === 'syncing'"
        @click="$emit('sync')"
        title="同步到云端"
      >
        <el-icon :size="14" :class="{ spinning: authStore.syncStatus === 'syncing' }">
          <RefreshRight />
        </el-icon>
      </button>
    </div>
  </div>

  <AuthLoginDialog v-model="dialogVisible" />
  <AccountSettingsDialog v-model="settingsVisible" />
  <SignOutConfirmDialog v-model="signOutDialogVisible" />
</template>

<script setup>
import { RefreshRight } from '@element-plus/icons-vue'
import { computed, ref } from 'vue'
import { useAuthStore } from '../stores/authStore'
import AccountSettingsDialog from './dialogs/AccountSettingsDialog.vue'
import AuthLoginDialog from './dialogs/AuthLoginDialog.vue'
import SignOutConfirmDialog from './dialogs/SignOutConfirmDialog.vue'

defineEmits(['sync'])

const authStore = useAuthStore()

const dialogVisible         = ref(false)
const settingsVisible       = ref(false)
const signOutDialogVisible  = ref(false)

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
  padding: 3px 6px;
  color: #4a7c57;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  transition: background 0.12s;
}
.sync-btn:hover:not(:disabled) { background: rgba(74, 124, 87, 0.1); }
.sync-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.spinning {
  animation: spin 0.7s linear infinite;
}
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
</style>
