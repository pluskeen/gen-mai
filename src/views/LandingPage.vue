<template>
  <div ref="landingRef" class="landing" @scroll="onLandingScroll">
    <header class="nav" :class="{ 'nav--solid': pastHero }">
      <a class="nav-brand" href="/" @click.prevent="scrollToTop">
        <LogoIcon class="nav-logo" aria-hidden="true" />
        <span>根脉</span>
      </a>
      <a class="nav-enter" href="/app">进入应用</a>
    </header>

    <!-- 首屏：全幅族谱 + 品牌锚点 -->
    <section id="hero" class="hero">
      <div class="hero-stage" aria-hidden="true">
        <div class="hero-photo" />
        <div class="hero-veil" />
      </div>

      <div class="hero-copy">
        <div class="hero-brand">
          <LogoIcon class="hero-logo" aria-hidden="true" />
          <h1 class="hero-name">根脉</h1>
        </div>
        <p class="hero-line">把家族关系，画成一眼能懂的树。</p>
        <p class="hero-desc">可视化族谱 · 称呼自动推导 · 云同步与只读分享</p>
        <a class="btn-cta" href="/app">立即开始</a>
      </div>

      <button class="hero-scroll" type="button" @click="scrollToShowcase">
        <span>继续了解</span>
        <i />
      </button>
    </section>

    <!-- 第二屏：产品能力用真实族谱图说话 -->
    <section id="showcase" class="showcase">
      <div class="showcase-inner">
        <div class="showcase-head">
          <h2 class="showcase-title">族谱不只是名单，是可推导的亲缘</h2>
          <button type="button" class="back-top-inline" @click="scrollToTop">
            ↑ 回到首页
          </button>
        </div>
        <p class="showcase-lead">
          以唐太宗近支为例：四辈人、兄弟姻亲与堂亲同屏可见。滚入后自动演示，也可点「重播」。
        </p>

        <FeatureDemo
          title="称呼自动推导"
          desc="从未选中的全树开始，点选李显为本人后，树上即时出现曾祖父、爷爷、爸爸等称呼，再放大到本人附近。"
          alt="以李显为本人的四代族谱称呼示意"
          base-src="/screenshot.png"
          result-src="/screenshot-kinship.png"
          :focus-x="58"
          :focus-y="82"
          :zoom="1.9"
          reveal-label="1. 点选李显，称呼出现"
          focus-label="2. 放大聚焦本人"
        />

        <FeatureDemo
          title="旁系与姻亲"
          desc="同样从未选中全树开始，改以李承宗为本人，旁系姻亲称呼随之重算，再放大到其分支。"
          alt="以李承宗为本人的旁系姻亲示意"
          base-src="/screenshot.png"
          result-src="/screenshot-branch.png"
          :focus-x="18"
          :focus-y="56"
          :zoom="1.85"
          reveal-label="1. 点选李承宗，称呼重算"
          focus-label="2. 放大旁系分支"
          rtl
        />

        <p class="showcase-note">
          示意图取材唐太宗家族一支，并非完整帝系；人物头像为公有领域历史画像或示意画像，仅供演示。
        </p>
      </div>
    </section>

    <footer class="footer">
      <div class="footer-inner">
        <span>Copyright © {{ year }} · Carson · 根脉</span>
        <span class="beian" />
      </div>
    </footer>

    <button
      v-show="pastHero"
      type="button"
      class="fab-top"
      @click="scrollToTop"
    >
      ↑ 回顶
    </button>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import FeatureDemo from '../components/landing/FeatureDemo.vue'
import LogoIcon from '@/assets/logo.svg?component'

const year = new Date().getFullYear()
const landingRef = ref(null)
const pastHero = ref(false)

function scrollToShowcase() {
  const root = landingRef.value
  const target = root?.querySelector('#showcase')
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function scrollToTop() {
  landingRef.value?.scrollTo({ top: 0, behavior: 'smooth' })
}

function onLandingScroll() {
  const top = landingRef.value?.scrollTop ?? 0
  pastHero.value = top > window.innerHeight * 0.55
}

onMounted(() => {
  onLandingScroll()
  // 路由再次进入首页时确保从顶部开始
  landingRef.value?.scrollTo({ top: 0 })
})

onBeforeUnmount(() => {
  pastHero.value = false
})
</script>

<style scoped>
.landing {
  --ink: #1a2e22;
  --ink-soft: #2d4a38;
  --moss: #3f6b4d;
  --paper: #e8efe9;

  height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  background: var(--ink);
  color: var(--paper);
  font-family: 'Noto Sans SC', 'PingFang SC', 'Hiragino Sans GB', sans-serif;
}

/* ── Nav ── */
.nav {
  position: fixed;
  inset: 0 0 auto;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 36px;
  background: linear-gradient(to bottom, rgba(14, 28, 20, 0.55), transparent);
  pointer-events: none;
  transition: background 0.25s ease, backdrop-filter 0.25s ease;
}
.nav--solid {
  background: rgba(12, 24, 18, 0.88);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid rgba(232, 239, 233, 0.08);
}
.nav > * {
  pointer-events: auto;
}

.nav-brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: rgba(255, 255, 255, 0.92);
  text-decoration: none;
  font-family: 'Noto Serif SC', 'Songti SC', serif;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.28em;
  cursor: pointer;
}
.nav-logo {
  width: 22px;
  height: 22px;
  color: rgba(255, 255, 255, 0.92);
}

.nav-enter {
  padding: 8px 18px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 999px;
  color: #fff;
  text-decoration: none;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.04em;
  backdrop-filter: blur(8px);
  background: rgba(255, 255, 255, 0.08);
  transition: background 0.2s, border-color 0.2s;
}
.nav-enter:hover {
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.55);
}

/* ── Hero ── */
.hero {
  position: relative;
  min-height: 100%;
  min-height: 100dvh;
  display: flex;
  align-items: flex-end;
  padding: 0 36px 72px;
  overflow: hidden;
}

.hero-stage {
  position: absolute;
  inset: 0;
  z-index: 0;
}

.hero-photo {
  position: absolute;
  inset: -3%;
  background-image: url('/screenshot.png');
  background-position: 58% 40%;
  background-size: cover;
  background-repeat: no-repeat;
  filter: saturate(0.92) contrast(1.02);
  animation: hero-drift 28s ease-in-out infinite alternate;
  will-change: transform;
}

.hero-veil {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(105deg, rgba(10, 20, 15, 0.9) 0%, rgba(10, 20, 15, 0.62) 28%, rgba(10, 20, 15, 0.18) 52%, rgba(10, 20, 15, 0.08) 72%, rgba(10, 20, 15, 0.28) 100%),
    linear-gradient(0deg, rgba(10, 20, 15, 0.72) 0%, rgba(10, 20, 15, 0.12) 38%, rgba(10, 20, 15, 0.2) 100%);
}

.hero-copy {
  position: relative;
  z-index: 1;
  max-width: 560px;
  animation: hero-rise 0.9s ease-out both;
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
  color: #f3f7f4;
  filter: drop-shadow(0 6px 18px rgba(0, 0, 0, 0.35));
  animation: logo-breathe 4.8s ease-in-out infinite;
}

.hero-name {
  margin: 0;
  font-family: 'Noto Serif SC', 'Songti SC', serif;
  font-size: clamp(52px, 8vw, 84px);
  font-weight: 700;
  letter-spacing: 0.22em;
  line-height: 1;
  color: #fff;
  text-indent: 0.08em;
}

.hero-line {
  margin: 0 0 14px;
  font-size: clamp(20px, 2.6vw, 28px);
  font-weight: 500;
  letter-spacing: 0.06em;
  line-height: 1.45;
  color: rgba(255, 255, 255, 0.94);
}

.hero-desc {
  margin: 0 0 34px;
  font-size: 15px;
  line-height: 1.7;
  letter-spacing: 0.08em;
  color: rgba(232, 239, 233, 0.72);
}

.btn-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 148px;
  padding: 14px 34px;
  border-radius: 999px;
  background: #fff;
  color: var(--ink-soft);
  text-decoration: none;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.12em;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
  transition: transform 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
}
.btn-cta:hover {
  transform: translateY(-2px);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.34);
  background: #f7fbf8;
}

.hero-scroll {
  position: absolute;
  right: 36px;
  bottom: 28px;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 8px 10px;
  border: 0;
  background: transparent;
  color: rgba(255, 255, 255, 0.55);
  font: inherit;
  font-size: 11px;
  letter-spacing: 0.18em;
  cursor: pointer;
  animation: hero-rise 1.1s 0.25s ease-out both;
}
.hero-scroll:hover {
  color: rgba(255, 255, 255, 0.88);
}
.hero-scroll i {
  width: 1px;
  height: 28px;
  background: linear-gradient(to bottom, rgba(255, 255, 255, 0.55), transparent);
  animation: scroll-pulse 1.8s ease-in-out infinite;
}

/* ── Showcase ── */
.showcase {
  position: relative;
  background:
    radial-gradient(ellipse 70% 50% at 80% 0%, rgba(90, 143, 104, 0.16), transparent 55%),
    linear-gradient(180deg, #13261c 0%, #0f1c15 100%);
  padding: 96px 36px 108px;
}

.showcase-inner {
  max-width: 1040px;
  margin: 0 auto;
}

.showcase-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}

.showcase-title {
  margin: 0;
  font-family: 'Noto Serif SC', 'Songti SC', serif;
  font-size: clamp(26px, 3.4vw, 36px);
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #f2f7f3;
}

.back-top-inline {
  flex-shrink: 0;
  margin-top: 6px;
  border: 1px solid rgba(232, 239, 233, 0.22);
  background: rgba(255, 255, 255, 0.06);
  color: rgba(232, 239, 233, 0.78);
  border-radius: 999px;
  padding: 8px 14px;
  font: inherit;
  font-size: 12px;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition: background 0.2s, border-color 0.2s, color 0.2s;
}
.back-top-inline:hover {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(232, 239, 233, 0.4);
  color: #fff;
}

.showcase-lead {
  margin: 0 0 56px;
  max-width: 36em;
  font-size: 16px;
  line-height: 1.8;
  color: rgba(232, 239, 233, 0.68);
}

.showcase-note {
  margin: 8px 0 0;
  font-size: 12px;
  letter-spacing: 0.04em;
  color: rgba(232, 239, 233, 0.38);
}

/* ── Footer ── */
.footer {
  background: #0b1510;
  padding: 22px 36px;
  border-top: 1px solid rgba(232, 239, 233, 0.08);
}

.footer-inner {
  max-width: 1040px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  color: rgba(232, 239, 233, 0.42);
}

.fab-top {
  position: fixed;
  right: 22px;
  bottom: 24px;
  z-index: 30;
  border: 1px solid rgba(255, 255, 255, 0.28);
  background: rgba(18, 34, 26, 0.88);
  color: #fff;
  border-radius: 999px;
  padding: 10px 16px;
  font: inherit;
  font-size: 13px;
  letter-spacing: 0.08em;
  cursor: pointer;
  backdrop-filter: blur(10px);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
  transition: background 0.2s, transform 0.2s;
}
.fab-top:hover {
  background: rgba(28, 52, 38, 0.95);
  transform: translateY(-1px);
}

/* ── Motion ── */
@keyframes hero-drift {
  from { transform: scale(1.04) translate3d(0, 0, 0); }
  to { transform: scale(1.1) translate3d(-1.4%, -0.8%, 0); }
}

@keyframes hero-rise {
  from {
    opacity: 0;
    transform: translateY(18px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes logo-breathe {
  0%, 100% { transform: translateY(0); opacity: 0.96; }
  50% { transform: translateY(-2px); opacity: 1; }
}

@keyframes scroll-pulse {
  0%, 100% { opacity: 0.35; transform: scaleY(0.85); transform-origin: top; }
  50% { opacity: 0.9; transform: scaleY(1); transform-origin: top; }
}

@media (prefers-reduced-motion: reduce) {
  .hero-photo,
  .hero-logo,
  .hero-scroll i,
  .hero-copy,
  .hero-scroll {
    animation: none;
  }
}

@media (max-width: 860px) {
  .nav {
    padding: 14px 20px;
  }
  .hero {
    padding: 0 20px 64px;
  }
  .hero-veil {
    background:
      linear-gradient(180deg, rgba(10, 20, 15, 0.28) 0%, rgba(10, 20, 15, 0.45) 40%, rgba(10, 20, 15, 0.9) 100%),
      linear-gradient(90deg, rgba(10, 20, 15, 0.35), rgba(10, 20, 15, 0.08));
  }
  .hero-photo {
    background-position: center 36%;
  }
  .hero-name {
    letter-spacing: 0.16em;
  }
  .hero-scroll {
    display: none;
  }
  .showcase {
    padding: 72px 20px 88px;
  }
  .showcase-head {
    flex-direction: column;
    align-items: flex-start;
  }
  .footer {
    padding: 20px;
  }
  .footer-inner {
    flex-direction: column;
    text-align: center;
  }
}
</style>
