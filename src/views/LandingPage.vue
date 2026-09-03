<template>
  <div class="landing">
    <!-- 顶部导航 -->
    <header class="nav">
      <span class="nav-brand">
        <LogoIcon class="nav-logo" aria-hidden="true" />
        根脉
      </span>
      <a class="nav-enter" href="/app">进入应用</a>
    </header>

    <!-- Hero -->
    <section class="hero">
      <div class="container hero-inner">
        <div class="hero-text">
          <div class="hero-brand">
            <LogoIcon class="hero-logo" aria-hidden="true" />
            <span class="hero-brand-name">根脉</span>
          </div>
          <h1 class="hero-title">记录家族传承<br>连接血脉情缘</h1>
          <p class="hero-desc">
            在线家族族谱管理工具，支持可视化展示、关系称呼自动推导、云端同步与只读分享。
          </p>
          <a class="btn-cta" href="/app">立即开始</a>
        </div>
        <div class="hero-screenshot">
          <img src="/screenshot.png" alt="根脉应用截图" />
        </div>
      </div>
    </section>

    <!-- 功能亮点 -->
    <section class="features">
      <div class="container">
        <div class="feature-grid">
          <div class="feature-card" v-for="f in features" :key="f.title">
            <div class="feature-icon" v-html="f.svg"></div>
            <h3>{{ f.title }}</h3>
            <p>{{ f.desc }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- Footer -->
    <footer class="footer">
      <div class="container footer-inner">
        <span>Copyright © {{ year }} · Carson · 根脉</span>
        <span class="beian">
          <!-- ICP 备案号申请后填入 -->
          <!-- <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">
            ICP 备案申请中
          </a> -->
          <!-- 公安备案申请后解除注释并填入真实号码
          <a href="http://www.beian.gov.cn/" target="_blank" rel="noopener noreferrer">
            <img src="/police-beian.png" alt="" style="width:16px;height:16px;vertical-align:-3px;margin-right:4px">
            沪公网安备 XXXXXXXXXX 号
          </a>
          -->
        </span>
      </div>
    </footer>
  </div>
</template>

<script setup>
import LogoIcon from '@/assets/logo.svg?component';

const year = new Date().getFullYear()

const features = [
  {
    title: '族谱可视化',
    desc: '树形布局直观展示成员与关系层级，支持缩放、拖拽与聚焦定位。',
    svg: `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="4" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/>
      <line x1="12" y1="6" x2="12" y2="11"/>
      <line x1="12" y1="11" x2="5" y2="17"/>
      <line x1="12" y1="11" x2="19" y2="17"/>
    </svg>`,
  },
  {
    title: '称呼自动推导',
    desc: '基于关系路径自动计算中文称呼，覆盖继亲、堂表、姻亲等复杂场景。',
    svg: `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
    </svg>`,
  },
  {
    title: '云同步与分享',
    desc: '数据云端实时同步，支持生成只读分享链接，让家人随时查阅。',
    svg: `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
      <path d="M9 18H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>
    </svg>`,
  },
]
</script>

<style scoped>
/* ───────── 门户页专用颜色（与 Logo 同色系，不影响应用内配色） ───────── */
.landing {
  --lp-green:        #53825c;
  --lp-green-dark:   #3f6647;
  --lp-green-deeper: #2d4c34;
  --lp-green-light:  #659e6f;
}

/* ───────── 基础容器 ───────── */
.landing {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--gm-canvas);
  color: var(--gm-text-primary);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial,
    'Noto Sans', sans-serif;
  overflow-y: auto;
  overflow-x: hidden;
}

.container {
  max-width: 1100px;
  width: 100%;
  margin: 0 auto;
  padding: 0 32px;
}

/* ───────── 导航 ───────── */
.nav {
  position: sticky;
  top: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 40px;
  height: 60px;
  background: rgba(244, 240, 232, 0.9);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--gm-border);
}

.nav-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 20px;
  font-weight: 700;
  color: var(--lp-green);
  letter-spacing: 2px;
}

.nav-logo {
  width: 26px;
  height: 26px;
  flex-shrink: 0;
  color: var(--lp-green);
}

.nav-enter {
  padding: 7px 20px;
  background: var(--lp-green);
  color: #fff;
  border-radius: 6px;
  text-decoration: none;
  font-size: 14px;
  font-weight: 500;
  transition: background 0.2s;
}
.nav-enter:hover {
  background: var(--lp-green-dark);
}

/* ───────── Hero ───────── */
.hero {
  background: linear-gradient(135deg, var(--lp-green-deeper) 0%, var(--lp-green-dark) 50%, var(--lp-green) 100%);
  padding: 72px 0 64px;
  flex-shrink: 0;
}

.hero-inner {
  display: flex;
  align-items: center;
  gap: 56px;
}

.hero-text {
  flex: 0 0 420px;
}

.hero-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}

.hero-logo {
  width: 52px;
  height: 52px;
  flex-shrink: 0;
  color: rgba(255, 255, 255, 0.92);
}

.hero-brand-name {
  font-size: 36px;
  font-weight: 800;
  color: #fff;
  letter-spacing: 4px;
}

.hero-title {
  font-size: 40px;
  font-weight: 700;
  color: #fff;
  line-height: 1.3;
  margin-bottom: 20px;
  letter-spacing: 1px;
}

.hero-desc {
  font-size: 16px;
  color: rgba(255, 255, 255, 0.82);
  line-height: 1.8;
  margin-bottom: 32px;
}

.btn-cta {
  display: inline-block;
  padding: 12px 36px;
  background: #fff;
  color: var(--lp-green);
  border-radius: 8px;
  font-size: 16px;
  font-weight: 600;
  text-decoration: none;
  transition: box-shadow 0.2s, transform 0.15s;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
}
.btn-cta:hover {
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.24);
  transform: translateY(-1px);
}

.hero-screenshot {
  flex: 1;
  min-width: 0;
}
.hero-screenshot img {
  width: 100%;
  border-radius: 10px;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.35);
  transform: rotate(1.5deg);
  display: block;
}

/* ───────── 功能亮点 ───────── */
.features {
  padding: 72px 0;
  background: var(--gm-card);
  flex: 1;
}

.feature-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 28px;
}

.feature-card {
  background: var(--gm-canvas);
  border: 1px solid var(--gm-border);
  border-radius: 12px;
  padding: 32px 28px;
  text-align: center;
  transition: box-shadow 0.2s;
}
.feature-card:hover {
  box-shadow: var(--gm-shadow-md);
}

.feature-icon {
  color: var(--lp-green);
  margin-bottom: 16px;
  display: flex;
  justify-content: center;
}

.feature-card h3 {
  font-size: 17px;
  font-weight: 600;
  color: var(--gm-text-primary);
  margin-bottom: 10px;
}

.feature-card p {
  font-size: 14px;
  color: var(--gm-text-muted);
  line-height: 1.75;
}

/* ───────── Footer ───────── */
.footer {
  background: #2a3240;
  padding: 20px 0;
  flex-shrink: 0;
}

.footer-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.55);
}

.beian a {
  color: rgba(255, 255, 255, 0.5);
  text-decoration: none;
  margin-left: 16px;
  transition: color 0.15s;
}
.beian a:hover {
  color: rgba(255, 255, 255, 0.8);
}

/* ───────── 响应式 ───────── */
@media (max-width: 768px) {
  .hero-inner {
    flex-direction: column;
    gap: 36px;
  }
  .hero-text {
    flex: none;
  }
  .hero-title {
    font-size: 28px;
  }
  .feature-grid {
    grid-template-columns: 1fr;
  }
  .footer-inner {
    flex-direction: column;
    gap: 8px;
    text-align: center;
  }
  .beian a {
    margin: 0 8px;
  }
}
</style>
