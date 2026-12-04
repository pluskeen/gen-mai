<template>
  <div id="app">
    <router-view />
    <UpdateNotice
      v-if="versionInfo"
      :visible="hasUpdate"
      :info="versionInfo"
      @dismiss="dismiss"
    />
    <RecoveryPasswordDialog v-model="recoveryVisible" />
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import RecoveryPasswordDialog from './components/dialogs/RecoveryPasswordDialog.vue'
import UpdateNotice from './components/UpdateNotice.vue'
import { useVersionCheck } from './composables/useVersionCheck'
import { supabase } from './services/supabaseClient'

const { hasUpdate, versionInfo, check, dismiss } = useVersionCheck()
const recoveryVisible = ref(false)

onMounted(async () => {
  // 版本检查
  check()

  // Supabase 邮件验证/密码重置回调处理
  const hash = window.location.hash
  if (hash.includes('access_token=')) {
    const params = new URLSearchParams(hash.replace(/^#\/?/, ''))
    const accessToken  = params.get('access_token')
    const refreshToken = params.get('refresh_token')
    const type = params.get('type')
    if (accessToken && refreshToken) {
      await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
      if (type === 'recovery') recoveryVisible.value = true
    }
    // 清理 URL hash，避免 token 长期暴露在地址栏
    history.replaceState(null, '', window.location.pathname + window.location.search)
  }
})
</script>

<style>
*, *::before, *::after {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body, #app {
  width: 100%;
  height: 100%;
  overflow: hidden;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
    'Noto Sans', sans-serif;
}

/* 琉璃青·水墨 配色变量 */
:root {
  --gm-canvas:        #e8e4dc;
  --gm-card:          #f4f0e8;
  --gm-card-hover:    #ede8dc;
  --gm-border:        #c8c2b8;
  --gm-male:          #3d6e99;
  --gm-male-bg:       #e8f0f8;
  --gm-female:        #b05070;
  --gm-female-bg:     #f7e8ee;
  --gm-current-border:#c1392b;
  --gm-current-bg:    #fdf0ee;
  --gm-text-primary:  #3c3a36;
  --gm-text-muted:    #7e7c78;
  --gm-relation:      #6b9e8f;
  --gm-line:          #b0bac5;
  --gm-marriage-line: #5a8fa0;
  --gm-panel-bg:      rgba(244, 240, 232, 0.92);
  --gm-shadow-sm:     0 2px 10px rgba(40, 55, 75, 0.10);
  --gm-shadow-md:     0 4px 18px rgba(40, 55, 75, 0.16);
  /* 覆盖 Element Plus 主色 */
  --el-color-primary:         #3d6e99;
  --el-color-primary-light-3: #7a9abb;
  --el-color-primary-light-5: #9eb6cc;
  --el-color-primary-light-7: #c2d2de;
  --el-color-primary-light-8: #d4e0ea;
  --el-color-primary-light-9: #e6ecf2;
  --el-color-primary-dark-2:  #2f5578;
}

.el-drawer__header {
  margin-bottom: 5px;
}
</style>

