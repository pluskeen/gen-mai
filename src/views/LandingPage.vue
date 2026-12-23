<template>
  <div class="landing">
    <OrbitRings />

    <main class="stage">
      <p class="eyebrow">家族族谱</p>
      <h1 class="name">根脉</h1>
      <p class="lead">把家族关系，画成一眼能懂的树。</p>
      <p class="desc">可视化族谱 · 称呼自动推导 · 云同步与只读分享</p>
      <a class="btn-cta" href="/app">进入</a>
    </main>

    <p class="legal">Copyright © {{ year }} · 根脉</p>
  </div>
</template>

<script setup>
import OrbitRings from "../components/landing/OrbitRings.vue"

const year = new Date().getFullYear()
</script>

<style>
@font-face {
  font-family: "Huiwen Mincho";
  src: url("/fonts/huiwen-mincho.woff2") format("woff2");
  font-display: swap;
}
@font-face {
  font-family: "Zhuque Fangsong";
  src: url("/fonts/zhuque-fangsong.woff2") format("woff2");
  font-display: swap;
}
@font-face {
  font-family: "Slidefu";
  src: url("/fonts/slidefu.woff2") format("woff2");
  font-display: swap;
}
@font-face {
  font-family: "LXGW WenKai";
  src: url("/fonts/lxgw-wenkai.woff2") format("woff2");
  font-display: swap;
}
</style>

<style scoped>
.landing {
  --ink: #221f1c;
  --ink-soft: #46413a;
  --paper: #f3eee4;
  --paper-lift: #f7f3eb;
  --muted: #7c7469;
  --seal: #9a5a62;
  --font-huiwen: "Huiwen Mincho", "Zhuque Fangsong", "Songti SC", serif;
  --font-zhuque: "Zhuque Fangsong", "Huiwen Mincho", "Songti SC", serif;
  --font-wenkai: "LXGW WenKai", "Kaiti SC", serif;

  position: relative;
  width: 100%;
  height: 100%;
  height: 100dvh;
  display: grid;
  grid-template-rows: 1fr auto;
  justify-items: center;
  align-items: center;
  overflow: clip;
  background: radial-gradient(circle at 50% 48%, var(--paper-lift) 0%, var(--paper) 62%);
  color: var(--ink);
  font-family: var(--font-wenkai);
}

.stage {
  position: relative;
  z-index: 2;
  width: min(420px, calc(100% - 40px));
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px 20px;
  text-align: center;
  animation: stage-rise 0.9s ease-out both;
}

.eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 10px;
  font-family: var(--font-wenkai);
  font-size: 12px;
  letter-spacing: 0.22em;
  color: var(--muted);
  animation: fade-soft 1.1s ease-out both;
}

.eyebrow::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--seal);
}

.name {
  margin: 0 0 14px;
  font-family: var(--font-huiwen);
  font-size: clamp(64px, 9.6vw, 108px);
  font-weight: 600;
  letter-spacing: 0.16em;
  line-height: 1;
  text-indent: 0.12em;
  color: var(--ink);
}

.lead {
  margin: 0 0 8px;
  font-family: var(--font-wenkai);
  font-size: 16px;
  font-weight: 400;
  line-height: 1.65;
  letter-spacing: 0.08em;
  color: var(--ink-soft);
  animation: fade-soft 1.2s 0.08s ease-out both;
}

.desc {
  margin: 0 0 26px;
  font-family: var(--font-zhuque);
  font-size: 12.5px;
  line-height: 1.6;
  letter-spacing: 0.06em;
  color: #7a7369;
  animation: fade-soft 1.3s 0.16s ease-out both;
}

.btn-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 120px;
  height: 40px;
  padding: 0 26px;
  border-radius: 7px;
  background: #2e2b27;
  color: var(--paper);
  text-decoration: none;
  font-family: var(--font-zhuque);
  font-size: 14px;
  font-weight: 400;
  letter-spacing: 0.16em;
  transition: background-color 180ms ease, transform 180ms ease;
  animation: fade-soft 1.2s 0.24s ease-out both;
}
.btn-cta:hover {
  transform: translateY(-1px);
  background: #3d3934;
}

.legal {
  position: relative;
  z-index: 3;
  width: 100%;
  margin: 0;
  padding: 32px 16px max(14px, env(safe-area-inset-bottom));
  text-align: center;
  font-family: var(--font-zhuque);
  font-size: 12px;
  color: #857d72;
  background: linear-gradient(
    to top,
    var(--paper) 60%,
    rgba(243, 238, 228, 0.85) 82%,
    rgba(243, 238, 228, 0) 100%
  );
}

@keyframes stage-rise {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes fade-soft {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@media (max-width: 560px) {
  .name {
    font-size: clamp(48px, 14vw, 68px);
    letter-spacing: 0.14em;
  }

  .desc {
    max-width: 16em;
  }
}

@media (prefers-reduced-motion: reduce) {
  .stage,
  .eyebrow,
  .lead,
  .desc,
  .btn-cta {
    animation: none;
  }
}
</style>
