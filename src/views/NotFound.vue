<template>
  <div class="not-found">
    <div class="not-found-inner">
      <LogoIcon class="not-found-logo" aria-hidden="true" />
      <h1 class="not-found-code">404</h1>
      <p class="not-found-msg">页面不见了</p>
      <div class="not-found-actions">
        <a href="/" class="btn-home">回到首页</a>
        <a href="/app" class="btn-app">进入应用</a>
      </div>
    </div>
  </div>
</template>

<script setup>
import LogoIcon from '@/assets/logo.svg?component';
</script>

<style scoped>
.not-found {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--gm-canvas);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
    'Noto Sans', sans-serif;
}

.not-found-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}

.not-found-logo {
  width: 64px;
  height: 64px;
  color: var(--gm-relation);
  opacity: 0.5;
}

.not-found-code {
  font-size: 96px;
  font-weight: 800;
  color: var(--gm-text-muted);
  line-height: 1;
  letter-spacing: -4px;
}

.not-found-msg {
  font-size: 18px;
  color: var(--gm-text-muted);
}

.not-found-actions {
  display: flex;
  gap: 12px;
  margin-top: 8px;
}

.btn-home,
.btn-app {
  padding: 9px 24px;
  border-radius: 6px;
  font-size: 14px;
  font-weight: 500;
  text-decoration: none;
  transition: opacity 0.2s;
}

.btn-home {
  background: var(--gm-card);
  color: var(--gm-text-primary);
  border: 1px solid var(--gm-border);
}

.btn-app {
  background: var(--gm-male);
  color: #fff;
}

.btn-home:hover,
.btn-app:hover {
  opacity: 0.8;
}
</style>
