<template>
  <figure class="demo" :class="{ 'demo--rtl': rtl }">
    <div class="demo-stage" ref="stageRef">
      <div class="demo-viewport" :class="`is-${phase}`" :style="viewportStyle">
        <img
          class="demo-img demo-img--base"
          :src="baseSrc"
          alt=""
          draggable="false"
        />
        <img
          class="demo-img demo-img--result"
          :src="resultSrc"
          :alt="alt"
          draggable="false"
        />
      </div>

      <div class="demo-hud">
        <span class="demo-step">{{ stepLabel }}</span>
        <button type="button" class="demo-replay" @click="replay">重播</button>
      </div>
    </div>

    <figcaption class="demo-caption">
      <strong>{{ title }}</strong>
      <span>{{ desc }}</span>
    </figcaption>
  </figure>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  title: { type: String, required: true },
  desc: { type: String, required: true },
  alt: { type: String, default: '' },
  baseSrc: { type: String, required: true },
  resultSrc: { type: String, required: true },
  /** 聚焦中心，百分比 0–100 */
  focusX: { type: Number, default: 50 },
  focusY: { type: Number, default: 50 },
  zoom: { type: Number, default: 1.85 },
  rtl: { type: Boolean, default: false },
  revealLabel: { type: String, default: '1. 点选本人，称呼出现' },
  focusLabel: { type: String, default: '2. 放大聚焦变化点' },
})

const stageRef = ref(null)
const phase = ref('idle') // idle | reveal | focus | hold
let timers = []
let observer = null
let hasPlayed = false

const stepLabel = computed(() => {
  if (phase.value === 'idle') return '0. 未选中 · 先看全树'
  if (phase.value === 'reveal') return props.revealLabel
  if (phase.value === 'focus') return props.focusLabel
  return '演示完成'
})

const viewportStyle = computed(() => {
  if (phase.value !== 'focus' && phase.value !== 'hold') {
    return {
      transform: 'scale(1) translate(0px, 0px)',
    }
  }
  // 把 focus 点移向视口中心：translate 用百分比相对自身
  const tx = (50 - props.focusX) * (props.zoom - 1) / props.zoom
  const ty = (50 - props.focusY) * (props.zoom - 1) / props.zoom
  return {
    transform: `scale(${props.zoom}) translate(${tx}%, ${ty}%)`,
  }
})

function clearTimers() {
  timers.forEach(clearTimeout)
  timers = []
}

function runSequence() {
  clearTimers()
  // 先停在未选中全树，让观众看清「变化前」
  phase.value = 'idle'
  timers.push(setTimeout(() => { phase.value = 'reveal' }, 1100))
  timers.push(setTimeout(() => { phase.value = 'focus' }, 2400))
  timers.push(setTimeout(() => { phase.value = 'hold' }, 4000))
}

function replay() {
  hasPlayed = true
  runSequence()
}

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') {
    runSequence()
    return
  }
  observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0]
      if (!entry?.isIntersecting) return
      if (hasPlayed) return
      hasPlayed = true
      runSequence()
    },
    { threshold: 0.45 },
  )
  if (stageRef.value) observer.observe(stageRef.value)
})

onBeforeUnmount(() => {
  clearTimers()
  observer?.disconnect()
})

watch(
  () => [props.baseSrc, props.resultSrc],
  () => {
    hasPlayed = false
    phase.value = 'idle'
  },
)
</script>

<style scoped>
.demo {
  display: grid;
  grid-template-columns: 1.35fr 0.85fr;
  gap: 36px 48px;
  align-items: center;
  margin: 0 0 64px;
}

.demo--rtl {
  grid-template-columns: 0.85fr 1.35fr;
}
.demo--rtl .demo-stage {
  order: 2;
}
.demo--rtl .demo-caption {
  order: 1;
}

.demo-stage {
  position: relative;
  border-radius: 18px;
  overflow: hidden;
  background: #ebe4d8;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
  aspect-ratio: 2844 / 2248;
}

.demo-viewport {
  position: absolute;
  inset: 0;
  transform-origin: center center;
  transition: transform 1.15s cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

.demo-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  user-select: none;
  pointer-events: none;
}

.demo-img--base {
  opacity: 1;
  transition: opacity 0.7s ease;
}
.demo-img--result {
  opacity: 0;
  transition: opacity 0.85s ease;
}

.demo-viewport.is-reveal .demo-img--result,
.demo-viewport.is-focus .demo-img--result,
.demo-viewport.is-hold .demo-img--result {
  opacity: 1;
}
.demo-viewport.is-reveal .demo-img--base,
.demo-viewport.is-focus .demo-img--base,
.demo-viewport.is-hold .demo-img--base {
  opacity: 0;
}

.demo-hud {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 14px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  pointer-events: none;
}

.demo-step {
  padding: 7px 12px;
  border-radius: 999px;
  background: rgba(15, 28, 21, 0.72);
  color: rgba(242, 247, 243, 0.92);
  font-size: 12px;
  letter-spacing: 0.06em;
  backdrop-filter: blur(8px);
}

.demo-replay {
  pointer-events: auto;
  border: 1px solid rgba(255, 255, 255, 0.28);
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  border-radius: 999px;
  padding: 7px 14px;
  font: inherit;
  font-size: 12px;
  letter-spacing: 0.08em;
  cursor: pointer;
  backdrop-filter: blur(8px);
  transition: background 0.2s, border-color 0.2s;
}
.demo-replay:hover {
  background: rgba(255, 255, 255, 0.22);
  border-color: rgba(255, 255, 255, 0.5);
}

.demo-caption {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 8px 0;
}
.demo-caption strong {
  font-family: 'Noto Serif SC', 'Songti SC', serif;
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: #e8efe9;
}
.demo-caption span {
  font-size: 15px;
  line-height: 1.85;
  color: rgba(232, 239, 233, 0.66);
}

@media (prefers-reduced-motion: reduce) {
  .demo-viewport,
  .demo-img--base,
  .demo-img--result {
    transition: none;
  }
}

@media (max-width: 860px) {
  .demo,
  .demo--rtl {
    grid-template-columns: 1fr;
    gap: 18px;
    margin-bottom: 48px;
  }
  .demo--rtl .demo-stage,
  .demo--rtl .demo-caption {
    order: initial;
  }
}
</style>
