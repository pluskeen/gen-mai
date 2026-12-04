<template>
  <div
    class="hero-showcase"
    :class="`is-scene-${scene}`"
    aria-hidden="true"
  >
    <div class="hero-showcase__frame">
      <!-- 同一镜头贯穿三场，比例不断档 -->
      <div
        class="lens"
        :class="`is-${lens}`"
        :style="{ transitionDuration: lensDuration }"
      >
        <img
          v-for="layer in layers"
          :key="layer.id"
          class="layer"
          :class="{ 'is-on': activeId === layer.id }"
          :src="layer.src"
          alt=""
          draggable="false"
        />
        <div
          class="tap"
          :class="{ 'is-on': tapOn }"
          style="left: 50.2%; top: 37%"
        >
          <i /><i /><i />
        </div>
      </div>

      <div class="chip" :class="{ 'is-on': !!chip }">{{ chip }}</div>
    </div>

    <div class="hero-showcase__dots">
      <span
        v-for="i in 3"
        :key="i"
        class="dot"
        :class="{ 'is-on': scene === i - 1 }"
      />
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue";

/** 场景内叠层：示例 → 四种样式 → 收束经典 → 称谓 */
const layers = [
  { id: "overview", src: "/landing/overview.jpg" },
  { id: "curve", src: "/landing/style-curve.jpg" },
  { id: "polyline", src: "/landing/style-polyline.jpg" },
  { id: "elbow", src: "/landing/style-elbow.jpg" },
  { id: "relation", src: "/landing/style-relation.jpg" },
  { id: "kinship", src: "/landing/kinship.jpg" },
];

const STYLE_ORDER = ["curve", "polyline", "elbow", "relation", "curve"];

const scene = ref(0);
/** wide | mid | person */
const lens = ref("wide");
const lensDuration = ref("4.6s");
const activeId = ref("overview");
const chip = ref("");
const tapOn = ref(false);

let timers = [];
const reduced =
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

function clearTimers() {
  timers.forEach(clearTimeout);
  timers = [];
}

function later(ms, fn) {
  timers.push(setTimeout(fn, ms));
}

function setLens(next, duration) {
  lensDuration.value = duration;
  if (lens.value === next) return;
  // 先写入 duration，下一帧再改 transform，避免时长被吞
  requestAnimationFrame(() => {
    lens.value = next;
  });
}

function runLoop() {
  clearTimers();
  scene.value = 0;
  chip.value = "";
  tapOn.value = false;
  activeId.value = "overview";

  if (reduced) {
    lens.value = "mid";
    activeId.value = "curve";
    chip.value = "切换样式";
    later(2200, () => {
      scene.value = 2;
      activeId.value = "kinship";
      chip.value = "关系称谓";
      lens.value = "person";
    });
    later(5200, runLoop);
    return;
  }

  // ── 1：缓慢放大到 mid，完成后保持比例 ──
  setLens("wide", "0.01s");
  later(120, () => setLens("mid", "4.6s"));
  later(5000, () => {
    // ── 2：同比例切入样式轮换（≥4 种），角标只提示切换样式 ──
    scene.value = 1;
    chip.value = "切换样式";
    activeId.value = STYLE_ORDER[0];
  });

  const styleStart = 5000;
  const styleStep = 1150;
  STYLE_ORDER.forEach((id, i) => {
    if (i === 0) return;
    later(styleStart + i * styleStep, () => {
      activeId.value = id;
    });
  });

  // 收束经典曲线后稍停，再进 3
  const classicDone = styleStart + (STYLE_ORDER.length - 1) * styleStep + 900;
  later(classicDone, () => {
    scene.value = 2;
    chip.value = "";
    // 仍是经典曲线 + mid 比例，再丝滑推到李世民
    setLens("person", "1.85s");
  });

  // 推近到位后红点点击，再切到称谓层
  later(classicDone + 1950, () => {
    tapOn.value = true;
  });
  later(classicDone + 2350, () => {
    tapOn.value = false;
    activeId.value = "kinship";
    chip.value = "关系称谓";
  });

  // 停留后软复位循环
  later(classicDone + 5600, () => {
    scene.value = 0;
    chip.value = "";
    setLens("wide", "0.9s");
    activeId.value = "overview";
  });
  later(classicDone + 6600, runLoop);
}

onMounted(() => {
  runLoop();
});

onBeforeUnmount(() => {
  clearTimers();
});
</script>

<style scoped>
.hero-showcase {
  --frame-w: clamp(300px, min(58vw, 72vh * 1.45), 760px);
  width: var(--frame-w);
  max-width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.hero-showcase__frame {
  position: relative;
  width: 100%;
  aspect-ratio: 1600 / 1058;
  border-radius: 16px;
  overflow: hidden;
  background: #efe9df;
  box-shadow:
    0 22px 48px rgba(58, 50, 40, 0.14),
    0 0 0 1px rgba(58, 50, 40, 0.06);
}

.lens {
  position: absolute;
  inset: 0;
  /* 全程同一原点，避免 mid→person 时 origin 切换跳变 */
  transform-origin: 48% 36%;
  transform: scale(1) translate(0, 0);
  transition-property: transform;
  transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}
.lens.is-mid {
  transform: scale(1.18) translate(-1.1%, -0.5%);
}
.lens.is-person {
  transform: scale(1.7) translate(2.2%, 5.5%);
}

.layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  opacity: 0;
  transition: opacity 0.85s ease;
  user-select: none;
  pointer-events: none;
}
.layer.is-on {
  opacity: 1;
}

.chip {
  position: absolute;
  left: 14px;
  bottom: 14px;
  z-index: 3;
  padding: 7px 12px;
  border-radius: 999px;
  background: rgba(42, 34, 24, 0.72);
  color: rgba(255, 248, 236, 0.94);
  font-size: 12px;
  letter-spacing: 0.12em;
  backdrop-filter: blur(8px);
  opacity: 0;
  transform: translateY(6px);
  transition: opacity 0.35s ease, transform 0.35s ease;
  pointer-events: none;
}
.chip.is-on {
  opacity: 1;
  transform: translateY(0);
}

.tap {
  position: absolute;
  z-index: 4;
  width: 18px;
  height: 18px;
  margin: -9px 0 0 -9px;
  opacity: 0;
  pointer-events: none;
}
.tap.is-on {
  opacity: 1;
  animation: tap-pulse 0.55s ease-out;
}
.tap i {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 2px solid rgba(180, 64, 48, 0.85);
  background: rgba(180, 64, 48, 0.22);
}
.tap i:nth-child(2),
.tap i:nth-child(3) {
  animation: tap-ring 0.55s ease-out;
}
.tap i:nth-child(3) {
  animation-delay: 0.08s;
}

.hero-showcase__dots {
  display: flex;
  gap: 8px;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: rgba(58, 50, 40, 0.2);
  transition: background 0.25s, transform 0.25s;
}
.dot.is-on {
  background: rgba(58, 50, 40, 0.72);
  transform: scale(1.15);
}

@keyframes tap-pulse {
  0% { transform: scale(0.55); opacity: 0; }
  35% { transform: scale(1); opacity: 1; }
  100% { transform: scale(0.9); opacity: 0.35; }
}
@keyframes tap-ring {
  0% { transform: scale(1); opacity: 0.7; }
  100% { transform: scale(2.6); opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .lens,
  .layer,
  .chip {
    transition: none !important;
  }
  .tap.is-on {
    animation: none;
    opacity: 1;
  }
}

@media (max-width: 860px) {
  .hero-showcase {
    --frame-w: clamp(260px, 92vw, 560px);
  }
}
</style>
