<template>
  <div ref="rootRef" class="orbit-stage" aria-hidden="true" inert>
    <div class="orbit-mask">
      <svg
        v-for="ring in rings"
        :key="ring.id"
        class="ring"
        :class="['ring-' + ring.n, ring.font, { 'is-reverse': ring.reverse }]"
        viewBox="0 0 1000 1000"
        :style="{ '--dur': ring.dur, '--delay': ring.delay }"
      >
        <defs>
          <path :id="ring.id" :d="circlePath(ring.r)" />
        </defs>

        <text
          class="orbit-text"
          :style="{
            fontSize: ring.size + 'px',
            letterSpacing: ring.tracking,
          }"
        >
          <textPath :href="'#' + ring.id" :startOffset="ring.start">{{ ring.text }}</textPath>
        </text>
      </svg>
    </div>
    <div class="center-halo"></div>
  </div>
</template>

<script setup>
import { nextTick, onMounted, ref } from "vue"

const POOLS = [
  [
    "参天之木",
    "必有其根",
    "怀山之水",
    "必有其源",
    "国有史",
    "方有志",
    "家有谱",
    "谱牒者",
    "一家之史也",
    "三世不修谱",
    "谓之不孝",
    "尊祖故敬宗",
    "敬宗故收族",
    "慎终追远",
    "民德归厚矣",
  ],
  [
    "凡今之人",
    "莫如兄弟",
    "独在异乡为异客",
    "每逢佳节倍思亲",
    "烽火连三月",
    "家书抵万金",
    "但愿人长久",
    "千里共婵娟",
    "露从今夜白",
    "月是故乡明",
  ],
  [
    "清明时节雨纷纷",
    "路上行人欲断魂",
    "春风又绿江南岸",
    "明月何时照我还",
    "马上相逢无纸笔",
    "凭君传语报平安",
    "床前明月光",
    "疑是地上霜",
    "举头望明月",
    "低头思故乡",
  ],
  [
    "弟子入则孝",
    "出则弟",
    "老吾老以及人之老",
    "幼吾幼以及人之幼",
    "家和万事兴",
    "家之有谱",
    "犹国之有史",
    "枝有本",
    "水有源",
    "人有祖",
    "百善孝为先",
  ],
  [
    "爆竹声中一岁除",
    "春风送暖入屠苏",
    "遥知兄弟登高处",
    "遍插茱萸少一人",
    "谁言寸草心",
    "报得三春晖",
    "近乡情更怯",
    "不敢问来人",
    "儿童相见不相识",
    "笑问客从何处来",
  ],
]

function rotatePool(lines, offset) {
  const n = lines.length
  return lines.map((_, i) => lines[(i + offset) % n])
}

function circlePath(r) {
  return `M 500 ${500 - r} A ${r} ${r} 0 1 1 499.99 ${500 - r}`
}

function ringUnit(lines, withDots) {
  const joiner = withDots ? " · " : "  "
  return `${lines.join(joiner)}${joiner}`
}

const rootRef = ref(null)

const rings = ref(
  [
    {
      n: 1,
      id: "orbit-1",
      r: 214,
      size: 13,
      tracking: "0.22em",
      font: "is-wenkai",
      dur: "150s",
      delay: "-18s",
      reverse: false,
      start: "8%",
      pool: rotatePool(POOLS[1], 0),
      dots: false,
    },
    {
      n: 2,
      id: "orbit-2",
      r: 252,
      size: 12.5,
      tracking: "0.18em",
      font: "is-zhuque",
      dur: "190s",
      delay: "-42s",
      reverse: true,
      start: "27%",
      pool: rotatePool(POOLS[0], 4),
      dots: false,
    },
    {
      n: 3,
      id: "orbit-3",
      r: 318,
      size: 12,
      tracking: "0.16em",
      font: "is-huiwen",
      dur: "230s",
      delay: "-10s",
      reverse: false,
      start: "46%",
      pool: rotatePool(POOLS[2], 3),
      dots: true,
    },
    {
      n: 4,
      id: "orbit-4",
      r: 392,
      size: 11.5,
      tracking: "0.14em",
      font: "is-slidefu",
      dur: "275s",
      delay: "-70s",
      reverse: true,
      start: "63%",
      pool: rotatePool(POOLS[3], 5),
      dots: true,
    },
    {
      n: 5,
      id: "orbit-5",
      r: 458,
      size: 11,
      tracking: "0.12em",
      font: "is-wenkai",
      dur: "320s",
      delay: "-24s",
      reverse: false,
      start: "81%",
      pool: rotatePool(POOLS[4], 2),
      dots: false,
    },
  ].map((ring) => ({
    ...ring,
    unit: ringUnit(ring.pool, ring.dots),
    text: ringUnit(ring.pool, ring.dots).repeat(6),
  })),
)

async function fitRings() {
  const root = rootRef.value
  if (!root) return

  rings.value = rings.value.map((ring) => {
    const path = root.querySelector(`#${ring.id}`)
    const textPath = root.querySelector(`textPath[href="#${ring.id}"]`)
    const text = textPath?.parentElement
    if (!path || !text || !textPath) return ring

    const pathLen = path.getTotalLength()
    const source = ring.unit.repeat(18)
    let next = ""
    for (const ch of source) {
      const trial = next + ch
      textPath.textContent = trial
      if (text.getComputedTextLength() > pathLen * 0.992) break
      next = trial
    }

    return { ...ring, text: next || ring.unit }
  })

  await nextTick()
}

onMounted(async () => {
  const run = async () => {
    await nextTick()
    await fitRings()
  }

  try {
    await document.fonts?.ready
  } catch {
    // 字体未就绪时仍按当前度量铺纹样
  }
  await run()
  requestAnimationFrame(() => {
    run()
  })
  window.setTimeout(run, 240)
  window.setTimeout(run, 900)
})
</script>

<style scoped>
.orbit-stage {
  --orbit-size: min(146vmax, 1280px);
  position: fixed;
  inset: 0;
  z-index: 0;
  display: grid;
  place-items: center;
  overflow: clip;
  pointer-events: none;
}

.orbit-mask {
  position: absolute;
  left: 50%;
  top: 50%;
  width: var(--orbit-size);
  height: var(--orbit-size);
  pointer-events: none;
  transform: translate(-50%, -50%);
  animation: orbit-enter 1.15s ease-out both;
  -webkit-mask-image: radial-gradient(
    circle at center,
    transparent 0%,
    transparent 19%,
    rgba(0, 0, 0, 0.5) 30%,
    #000 52%,
    rgba(0, 0, 0, 0.55) 80%,
    rgba(0, 0, 0, 0.2) 94%,
    transparent 100%
  );
  mask-image: radial-gradient(
    circle at center,
    transparent 0%,
    transparent 19%,
    rgba(0, 0, 0, 0.5) 30%,
    #000 52%,
    rgba(0, 0, 0, 0.55) 80%,
    rgba(0, 0, 0, 0.2) 94%,
    transparent 100%
  );
}

.center-halo {
  position: absolute;
  width: min(68vw, 480px);
  aspect-ratio: 1;
  border-radius: 50%;
  pointer-events: none;
  background: radial-gradient(
    circle,
    rgba(243, 238, 228, 0.96) 0%,
    rgba(243, 238, 228, 0.78) 56%,
    rgba(243, 238, 228, 0) 78%
  );
}

.ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  transform-origin: center;
  will-change: transform;
  animation: spin-cw var(--dur, 180s) linear infinite;
  animation-delay: var(--delay, 0s);
}

.ring.is-reverse {
  animation-name: spin-ccw;
}

.ring-1 { opacity: 0.3; }
.ring-2 { opacity: 0.24; }
.ring-3 { opacity: 0.19; }
.ring-4 {
  opacity: 0.14;
  filter: blur(0.4px);
}
.ring-5 {
  opacity: 0.12;
  filter: blur(0.8px);
}

.orbit-text {
  fill: #3a342c;
}

.is-huiwen .orbit-text {
  font-family: "Huiwen Mincho", "Zhuque Fangsong", "Songti SC", serif;
}
.is-zhuque .orbit-text {
  font-family: "Zhuque Fangsong", "Huiwen Mincho", "Songti SC", serif;
}
.is-slidefu .orbit-text {
  font-family: "Slidefu", "LXGW WenKai", "Kaiti SC", serif;
}
.is-wenkai .orbit-text {
  font-family: "LXGW WenKai", "Kaiti SC", serif;
}

@keyframes spin-cw {
  to {
    transform: rotate(360deg);
  }
}
@keyframes spin-ccw {
  to {
    transform: rotate(-360deg);
  }
}
@keyframes orbit-enter {
  from {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.96);
  }
  to {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
}

@media (max-width: 640px) {
  .orbit-stage {
    --orbit-size: 175vmax;
  }

  .orbit-mask {
    -webkit-mask-image: radial-gradient(
      circle at center,
      transparent 0%,
      transparent 24%,
      rgba(0, 0, 0, 0.42) 33%,
      #000 50%,
      rgba(0, 0, 0, 0.48) 78%,
      rgba(0, 0, 0, 0.18) 94%,
      transparent 100%
    );
    mask-image: radial-gradient(
      circle at center,
      transparent 0%,
      transparent 24%,
      rgba(0, 0, 0, 0.42) 33%,
      #000 50%,
      rgba(0, 0, 0, 0.48) 78%,
      rgba(0, 0, 0, 0.18) 94%,
      transparent 100%
    );
  }

  .center-halo {
    width: min(92vw, 480px);
  }

  .ring-4 {
    opacity: 0.13;
    filter: blur(0.6px);
  }
  .ring-5 {
    opacity: 0.12;
    filter: blur(0.9px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .orbit-mask,
  .ring {
    animation: none;
  }

  .orbit-mask {
    transform: translate(-50%, -50%);
  }
}
</style>
