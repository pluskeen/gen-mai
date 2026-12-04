<template>
  <div class="landing">
    <header class="nav">
      <a class="nav-brand" href="/" @click.prevent>
        <LogoIcon class="nav-logo" aria-hidden="true" />
        <span>根脉</span>
      </a>
      <a class="nav-enter" href="/app">进入应用</a>
    </header>

    <section class="hero">
      <div class="hero-bg" aria-hidden="true">
        <div class="hero-bg__photo" />
        <div class="hero-bg__veil" />
      </div>

      <div class="hero-layout">
        <div class="hero-copy">
          <div class="hero-brand">
            <LogoIcon class="hero-logo" aria-hidden="true" />
            <h1 class="hero-name">根脉</h1>
          </div>
          <p class="hero-line">把家族关系，画成一眼能懂的树。</p>
          <p class="hero-desc">可视化族谱 · 称呼自动推导 · 云同步与只读分享</p>
          <a class="btn-cta" href="/app">立即开始</a>
        </div>

        <HeroShowcase class="hero-demo" />
      </div>
    </section>

    <footer class="footer">
      <div class="footer-inner">
        <span>Copyright © {{ year }} · Carson · 根脉</span>
        <span class="beian" />
      </div>
    </footer>
  </div>
</template>

<script setup>
import HeroShowcase from "../components/landing/HeroShowcase.vue";
import LogoIcon from "@/assets/logo.svg?component";

const year = new Date().getFullYear();
</script>

<style scoped>
.landing {
  /* 冷米灰纸色：去黄，配合古书氛围底图 */
  --ink: #2f2c28;
  --ink-soft: #524c45;
  --paper: #f4f2ee;
  --paper-deep: #ebe8e2;
  --muted: rgba(47, 44, 40, 0.58);

  min-height: 100%;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--paper);
  color: var(--ink);
  font-family: "Noto Sans SC", "PingFang SC", "Hiragino Sans GB", sans-serif;
  overflow-x: hidden;
}

.nav {
  position: absolute;
  inset: 0 0 auto;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 36px;
  background: linear-gradient(to bottom, rgba(244, 242, 238, 0.88), transparent);
  pointer-events: none;
}
.nav > * {
  pointer-events: auto;
}

.nav-brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--ink);
  text-decoration: none;
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.28em;
}
.nav-logo {
  width: 22px;
  height: 22px;
  color: var(--ink);
}

.nav-enter {
  padding: 8px 18px;
  border: 1px solid rgba(47, 44, 40, 0.18);
  border-radius: 999px;
  color: var(--ink);
  text-decoration: none;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.04em;
  backdrop-filter: blur(8px);
  background: rgba(255, 255, 255, 0.62);
  transition: background 0.2s, border-color 0.2s;
}
.nav-enter:hover {
  background: rgba(255, 255, 255, 0.92);
  border-color: rgba(47, 44, 40, 0.34);
}

.hero {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  padding: 96px 36px 56px;
  overflow: hidden;
}

.hero-bg {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  background: linear-gradient(165deg, #f7f6f3 0%, #f1efea 55%, #eceae4 100%);
}

.hero-bg__photo {
  position: absolute;
  inset: -4% -2% -8% auto;
  width: min(82vw, 1040px);
  background-image: url("/landing/bg-atmosphere.jpg");
  background-size: cover;
  background-position: 78% 62%;
  background-repeat: no-repeat;
  opacity: 0.58;
  filter: saturate(0.78) contrast(0.98) brightness(1.04);
  transform: scale(1.03);
  pointer-events: none;
}

.hero-bg__veil {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(105deg, rgba(244, 242, 238, 0.97) 0%, rgba(244, 242, 238, 0.82) 30%, rgba(244, 242, 238, 0.22) 54%, rgba(244, 242, 238, 0.06) 100%),
    linear-gradient(0deg, rgba(244, 242, 238, 0.55) 0%, transparent 26%, transparent 80%, rgba(244, 242, 238, 0.28) 100%);
  pointer-events: none;
}

.hero-layout {
  position: relative;
  z-index: 1;
  width: min(1180px, 100%);
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: clamp(28px, 4vw, 56px);
}

.hero-copy {
  flex: 0 1 420px;
  max-width: 460px;
  animation: hero-rise 0.85s ease-out both;
}

.hero-brand {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 22px;
}

.hero-logo {
  width: 56px;
  height: 56px;
  color: var(--ink);
  filter: drop-shadow(0 4px 12px rgba(58, 50, 40, 0.12));
  animation: logo-breathe 4.8s ease-in-out infinite;
}

.hero-name {
  margin: 0;
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: clamp(48px, 7vw, 78px);
  font-weight: 700;
  letter-spacing: 0.22em;
  line-height: 1;
  color: var(--ink);
  text-indent: 0.08em;
}

.hero-line {
  margin: 0 0 14px;
  font-size: clamp(18px, 2.2vw, 26px);
  font-weight: 500;
  letter-spacing: 0.06em;
  line-height: 1.45;
  color: var(--ink-soft);
}

.hero-desc {
  margin: 0 0 34px;
  font-size: 15px;
  line-height: 1.7;
  letter-spacing: 0.08em;
  color: var(--muted);
}

.btn-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 148px;
  padding: 14px 34px;
  border-radius: 999px;
  background: #454039;
  color: #f7f5f1;
  text-decoration: none;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.12em;
  box-shadow: 0 8px 22px rgba(47, 44, 40, 0.16);
  transition: transform 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
}
.btn-cta:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 28px rgba(47, 44, 40, 0.22);
  background: #35312c;
}

.hero-demo {
  flex: 0 1 auto;
  animation: hero-rise 1s 0.12s ease-out both;
}

.footer {
  position: relative;
  z-index: 1;
  background: rgba(247, 246, 243, 0.82);
  padding: 18px 36px;
  border-top: 1px solid rgba(47, 44, 40, 0.08);
}

.footer-inner {
  max-width: 1180px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  color: rgba(47, 44, 40, 0.45);
}

@keyframes hero-rise {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes logo-breathe {
  0%,
  100% {
    transform: translateY(0);
    opacity: 0.96;
  }
  50% {
    transform: translateY(-2px);
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero-logo,
  .hero-copy,
  .hero-demo {
    animation: none;
  }
}

@media (max-width: 960px) {
  .nav {
    padding: 14px 20px;
  }
  .hero {
    padding: 88px 20px 40px;
    align-items: flex-start;
  }
  .hero-bg__photo {
    inset: auto -8% -2% -8%;
    width: auto;
    height: 58%;
    opacity: 0.28;
    background-position: 60% 70%;
  }
  .hero-bg__veil {
    background:
      linear-gradient(180deg, rgba(244, 242, 238, 0.94) 0%, rgba(244, 242, 238, 0.72) 42%, rgba(244, 242, 238, 0.35) 100%),
      linear-gradient(0deg, rgba(244, 242, 238, 0.55) 0%, transparent 30%);
  }
  .hero-layout {
    flex-direction: column;
    align-items: stretch;
    gap: 28px;
  }
  .hero-copy {
    flex: none;
    max-width: none;
  }
  .hero-name {
    letter-spacing: 0.16em;
  }
  .hero-demo {
    align-self: center;
  }
  .footer {
    padding: 16px 20px;
  }
  .footer-inner {
    flex-direction: column;
    text-align: center;
  }
}
</style>
