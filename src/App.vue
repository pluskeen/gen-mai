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
import { useAuthStore } from './stores/authStore'

const { hasUpdate, versionInfo, check, dismiss } = useVersionCheck()
const recoveryVisible = ref(false)

onMounted(async () => {
  // 版本检查
  check()

  // 登录态尽早初始化（幂等），保证 /invite/:token 等页能拿到 isLoggedIn
  await useAuthStore().init()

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
  --gm-canvas:         #ece7db;
  --gm-paper:          #f3eee4;
  --gm-card:           #f3eee4;
  --gm-card-hover:     #ebe5d8;
  --gm-border:         #c4b9a8;
  --gm-ink:            #3a3832;
  --gm-ink-muted:      #7a756c;
  --gm-ink-line:       #8a939c;
  --gm-ink-line-soft:  #a8b0b8;
  --gm-male:           #3f5c6e;
  --gm-male-bg:        #e8ece8;
  --gm-male-accent:    #4a6a7c;
  --gm-female:         #8a4a52;
  --gm-female-bg:      #efe8e4;
  --gm-female-accent:  #9a5a62;
  --gm-cinnabar:       #a63d32;
  --gm-cinnabar-soft:  rgba(166, 61, 50, 0.12);
  --gm-path:           #9a6b3f;
  --gm-path-soft:      rgba(154, 107, 63, 0.2);
  --gm-current-border: #a63d32;
  --gm-current-bg:     #f7efe8;
  --gm-text-primary:   #3a3832;
  --gm-text-muted:     #7a756c;
  --gm-relation:       #5f7d72;
  --gm-line:           #8a939c;
  --gm-marriage-line:  #5f7a86;
  --gm-panel-bg:       rgba(243, 238, 228, 0.94);
  --gm-panel-bg-solid: rgba(243, 238, 228, 0.98);
  --gm-shadow-sm:      0 1px 6px rgba(50, 42, 30, 0.07);
  --gm-shadow-md:      0 3px 14px rgba(50, 42, 30, 0.11);
  /* 提交包预览（§8.3.1）：虚线 + 降饱和；色相沿用 §8.5（新增绿 / 修改墨青 / 删除红），
     非正式感由「虚线 + 半透明」承载，不用额外色系去和正式语义抢注意力 */
  --gm-preview:          #6f8f78; /* 新增 */
  --gm-preview-changed:  #5a7285; /* 修改 */
  --gm-preview-removed:  #a97070; /* 待删除 */
  /* 覆盖 Element Plus 主色（偏墨青） */
  --el-color-primary:         #3f5c6e;
  --el-color-primary-light-3: #6f8795;
  --el-color-primary-light-5: #95a8b3;
  --el-color-primary-light-7: #bbc9d0;
  --el-color-primary-light-8: #ced8dd;
  --el-color-primary-light-9: #e2e8eb;
  --el-color-primary-dark-2:  #324a59;
}

.el-drawer__header {
  margin-bottom: 5px;
}

/* ── Element Plus 确认框：保留文案里的换行 ──────────────────────
   ElMessageBox 把 message 塞进 <p> 且只按纯文本渲染，主题里没有给
   它设 white-space，于是文案里成段的 `\n\n` 全被折叠成空格 ——
   多句提示会挤成一长段（如未登录草稿的归属询问、同步前的风险说明）。
   正文里的换行是作者有意写的分行，按 pre-line 原样保留。 */
.el-message-box__message p {
  white-space: pre-line;
}

/* ── 拖动视口期间（useViewportPanZoom 在 body 上挂 gm-panning）──
   画布外的面板都在背景上做 backdrop-filter: blur()。拖动时背景整棵树在动，
   每个毛玻璃面板每帧都要重新采样模糊，是弱 GPU / 集显上掉帧的常见来源。
   拖动期间把这些面板降级为不透明底色，松手立刻恢复，观感几乎无差。 */
body.gm-panning .side-btn,
body.gm-panning .ba-btn,
body.gm-panning .zoom-controls,
body.gm-panning .change-status-bar,
body.gm-panning .ft-ctx,
body.gm-panning .switcher-trigger,
body.gm-panning .collab-pill,
body.gm-panning .switcher-panel,
body.gm-panning .layout-switcher__cycle,
body.gm-panning .dv-badge,
body.gm-panning .corner-top-right,
body.gm-panning .stats-panel,
body.gm-panning .auth-panel,
body.gm-panning .share-header {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  background: var(--gm-panel-bg-solid, rgba(243, 238, 228, 0.98));
}
</style>

