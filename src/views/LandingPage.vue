<template>
  <div
    ref="rootRef"
    class="landing"
    :class="phaseClass"
    @mousemove="onPointerMove"
    @mouseleave="onPointerLeave"
    @click="onLandingClick"
  >
    <PaperGround />
    <OrbitRings :awake="awake" :boost="ctaHover" />
    <InkGatherCanvas
      ref="inkRef"
      :phase="canvasPhase"
      :reduced="reducedMotion"
    />

    <main class="stage">
      <p class="eyebrow">家族族谱</p>
      <h1 class="name">根脉</h1>
      <p class="lead">把家族关系，画成一眼能懂的树。</p>
      <p class="desc">
        <span class="desc-part">可视化族谱 · 称呼自动推导</span>
        <span class="desc-sep"> · </span>
        <span class="desc-part">云同步与只读分享</span>
      </p>
      <a
        class="btn-cta"
        href="/app"
        @mouseenter="onCtaEnter"
        @mouseleave="onCtaLeave"
        @click="onEnter"
      >进入</a>
    </main>

    <p class="legal">Copyright © {{ year }} · 根脉</p>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue"
import { useRouter } from "vue-router"
import InkGatherCanvas from "../components/landing/InkGatherCanvas.vue"
import OrbitRings from "../components/landing/OrbitRings.vue"
import PaperGround from "../components/landing/PaperGround.vue"

const year = new Date().getFullYear()
const router = useRouter()
const rootRef = ref(null)
const inkRef = ref(null)
const awake = ref(false)
const revealing = ref(false)
const canvasPhase = ref("off")
const settled = ref(false)
const idle = ref(false)
const leaving = ref(false)
const ctaHover = ref(false)
const reducedMotion = ref(false)
const timers = []
const parallax = {
  tx: 0,
  ty: 0,
  x: 0,
  y: 0,
  raf: 0,
}

const phaseClass = computed(() => ({
  "is-awake": awake.value,
  "is-revealing": revealing.value,
  "is-settled": settled.value,
  "is-idle": idle.value,
  "is-leaving": leaving.value,
  "is-reduced": reducedMotion.value,
}))

function later(ms, fn) {
  const id = window.setTimeout(fn, ms)
  timers.push(id)
}

function clearTimers() {
  while (timers.length) window.clearTimeout(timers.pop())
}

function applyParallax() {
  const root = rootRef.value
  if (!root) return
  root.style.setProperty("--orbit-px", parallax.x.toFixed(4))
  root.style.setProperty("--orbit-py", parallax.y.toFixed(4))
  root.style.setProperty("--title-px", parallax.x.toFixed(4))
  root.style.setProperty("--title-py", parallax.y.toFixed(4))
}

function tickParallax() {
  parallax.raf = 0
  parallax.x += (parallax.tx - parallax.x) * 0.16
  parallax.y += (parallax.ty - parallax.y) * 0.16
  if (Math.abs(parallax.tx - parallax.x) < 0.0008) parallax.x = parallax.tx
  if (Math.abs(parallax.ty - parallax.y) < 0.0008) parallax.y = parallax.ty
  applyParallax()
  if (parallax.x !== parallax.tx || parallax.y !== parallax.ty) {
    parallax.raf = requestAnimationFrame(tickParallax)
  }
}

function queueParallax() {
  if (!parallax.raf) parallax.raf = requestAnimationFrame(tickParallax)
}

function canParallax() {
  return (
    !reducedMotion.value &&
    !leaving.value &&
    window.innerWidth >= 640 &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches
  )
}

function onPointerMove(event) {
  if (!canParallax()) return
  parallax.tx = (event.clientX / window.innerWidth) * 2 - 1
  parallax.ty = (event.clientY / window.innerHeight) * 2 - 1
  queueParallax()
}

function onPointerLeave() {
  if (!canParallax()) return
  parallax.tx = 0
  parallax.ty = 0
  queueParallax()
}

function onCtaEnter() {
  ctaHover.value = true
  inkRef.value?.pulse()
}

function onCtaLeave() {
  ctaHover.value = false
}

function finishIntro() {
  clearTimers()
  awake.value = true
  revealing.value = true
  settled.value = true
  idle.value = true
  inkRef.value?.dismissGather()
  canvasPhase.value = "idle"
}

function skipIntro() {
  if (leaving.value || settled.value) return
  finishIntro()
}

function onLandingClick(event) {
  if (event.target.closest?.(".btn-cta")) return
  skipIntro()
}

function onKeydown(event) {
  if (event.code !== "Space" && event.key !== " ") return
  if (event.target.closest?.("a, button, input, textarea")) return
  event.preventDefault()
  skipIntro()
}

function onEnter(event) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  if (leaving.value) return
  leaving.value = true
  later(reducedMotion.value ? 0 : 480, () => {
    router.push("/app")
  })
}

function playIntro() {
  if (reducedMotion.value) {
    finishIntro()
    return
  }

  awake.value = true
  later(200, () => {
    canvasPhase.value = "gather"
  })
  later(800, () => {
    revealing.value = true
  })
  later(2600, () => {
    settled.value = true
  })
  later(3600, () => {
    idle.value = true
    canvasPhase.value = "idle"
  })
}

onMounted(() => {
  reducedMotion.value = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  window.addEventListener("keydown", onKeydown)
  playIntro()
})

onBeforeUnmount(() => {
  clearTimers()
  if (parallax.raf) cancelAnimationFrame(parallax.raf)
  window.removeEventListener("keydown", onKeydown)
})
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
  --ink: #1f1d1b;
  --ink-soft: #46413a;
  --paper: #f3eee4;
  --paper-lift: #faf8f3;
  --muted: #7c7469;
  --seal: #9a5a62;
  --gold: #c49a45;
  --font-huiwen: "Huiwen Mincho", "Zhuque Fangsong", "Songti SC", serif;
  --font-zhuque: "Zhuque Fangsong", "Huiwen Mincho", "Songti SC", serif;
  --font-wenkai: "LXGW WenKai", "Kaiti SC", serif;
  --orbit-px: 0;
  --orbit-py: 0;
  --title-px: 0;
  --title-py: 0;

  position: relative;
  width: 100%;
  height: 100%;
  height: 100dvh;
  display: grid;
  grid-template-rows: 1fr auto;
  justify-items: center;
  align-items: center;
  overflow: clip;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-wenkai);
}

.stage {
  position: relative;
  z-index: 20;
  width: min(420px, calc(100% - 40px));
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px 20px;
  text-align: center;
  transform: translate3d(
    calc(var(--title-px) * 4px),
    calc(var(--title-py) * 4px),
    0
  );
  will-change: transform;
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
  opacity: 0;
  transform: translateY(12px);
  transition: opacity 0.7s ease-out, transform 0.7s ease-out;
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
  opacity: 0;
  filter: blur(8px);
  transform: scale(0.95);
  transition: opacity 0.95s ease-out, filter 0.95s ease-out, transform 0.95s ease-out;
}

.lead,
.desc,
.btn-cta {
  opacity: 0;
  transform: translateY(12px);
}

.lead {
  margin: 0 0 8px;
  font-family: var(--font-wenkai);
  font-size: 16px;
  font-weight: 400;
  line-height: 1.65;
  letter-spacing: 0.08em;
  color: var(--ink-soft);
  transition: opacity 0.75s 0.08s ease-out, transform 0.75s 0.08s ease-out;
}

.desc {
  margin: 0 0 26px;
  font-family: var(--font-zhuque);
  font-size: 12.5px;
  line-height: 1.6;
  letter-spacing: 0.06em;
  color: #7a7369;
  transition: opacity 0.8s 0.16s ease-out, transform 0.8s 0.16s ease-out;
}

.desc-part {
  white-space: nowrap;
}

.btn-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 120px;
  height: 40px;
  padding: 0 26px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: #2e2b27;
  color: var(--paper);
  text-decoration: none;
  font-family: var(--font-zhuque);
  font-size: 14px;
  font-weight: 400;
  letter-spacing: 0.16em;
  pointer-events: auto;
  transition: background-color 180ms ease, border-color 180ms ease, transform 0.8s 0.24s ease-out, opacity 0.8s 0.24s ease-out, box-shadow 180ms ease;
}
.landing.is-settled .btn-cta,
.landing.is-reduced .btn-cta {
  transition: background-color 180ms ease, border-color 180ms ease, transform 180ms ease, opacity 180ms ease, box-shadow 180ms ease;
}
.landing .btn-cta:hover,
.landing .btn-cta:focus-visible {
  transform: translateY(-2px);
  background: #3d3934;
  border-color: rgba(196, 154, 69, 0.55);
  box-shadow: 0 6px 16px rgba(47, 40, 30, 0.12);
}

.legal {
  position: relative;
  z-index: 21;
  width: 100%;
  margin: 0;
  padding: 32px 16px max(14px, env(safe-area-inset-bottom));
  text-align: center;
  font-family: var(--font-zhuque);
  font-size: 12px;
  color: #857d72;
  opacity: 0;
  transition: opacity 0.8s 0.2s ease-out;
  background: linear-gradient(
    to top,
    #eae4d7 60%,
    rgba(234, 228, 215, 0.85) 82%,
    rgba(234, 228, 215, 0) 100%
  );
}

.landing.is-revealing .name {
  opacity: 1;
  filter: blur(0);
  transform: scale(1);
}

.landing.is-settled .eyebrow,
.landing.is-settled .lead,
.landing.is-settled .desc,
.landing.is-settled .btn-cta {
  opacity: 1;
  transform: translateY(0);
}
.landing.is-settled .legal {
  opacity: 1;
}

.landing.is-reduced .name,
.landing.is-reduced .eyebrow,
.landing.is-reduced .lead,
.landing.is-reduced .desc,
.landing.is-reduced .btn-cta,
.landing.is-reduced .legal {
  transition: none;
  opacity: 1;
  filter: none;
  transform: none;
}

.landing.is-leaving {
  pointer-events: none;
  animation: scene-leave 0.48s ease-in forwards;
}

@keyframes scene-leave {
  to {
    opacity: 0;
    transform: scale(1.08);
  }
}

@media (max-width: 640px) {
  .stage {
    width: min(420px, calc(100% - 36px));
    padding: 18px 12px 28px;
    transform: translate3d(0, -3.6vh, 0);
  }

  .eyebrow {
    margin-bottom: 12px;
  }

  .name {
    margin-bottom: 16px;
    font-size: clamp(44px, 12.4vw, 60px);
    letter-spacing: 0.14em;
  }

  .lead {
    margin-bottom: 10px;
    font-size: 15px;
  }

  .desc {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    margin-bottom: 28px;
    max-width: none;
    font-size: 12px;
  }

  .desc-sep {
    display: none;
  }

  .btn-cta {
    min-width: 112px;
    height: 38px;
    font-size: 13px;
  }
}

@media (hover: none), (pointer: coarse) {
  .orbit-parallax {
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .stage,
  .name,
  .eyebrow,
  .lead,
  .desc,
  .btn-cta,
  .legal {
    animation: none;
    transition: none;
  }
}
</style>
