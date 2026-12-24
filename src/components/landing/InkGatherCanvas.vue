<template>
  <canvas ref="canvasRef" class="ink-gather" aria-hidden="true" />
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from "vue"
import { createInkGatherEngine } from "./inkGatherEngine"

const props = defineProps({
  phase: { type: String, default: "off" },
  reduced: { type: Boolean, default: false },
})

const emit = defineEmits(["ready"])

const canvasRef = ref(null)
let engine = null

function titleSafeZone() {
  const title = document.querySelector(".landing .name")
  if (!title) {
    return {
      x: window.innerWidth / 2,
      y: window.innerHeight * 0.42,
      r: Math.min(window.innerWidth, window.innerHeight) * 0.2,
    }
  }
  const rect = title.getBoundingClientRect()
  const lead = document.querySelector(".landing .lead")
  const button = document.querySelector(".landing .btn-cta")
  const leadRect = lead?.getBoundingClientRect()
  const buttonRect = button?.getBoundingClientRect()
  const bottom = Math.max(rect.bottom, leadRect?.bottom || 0, buttonRect?.bottom || 0)
  const width = Math.max(rect.width, leadRect?.width || 0, buttonRect?.width || 0)
  const height = bottom - rect.top
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + height / 2,
    r: Math.hypot(width / 2, height / 2) + 24,
  }
}

onMounted(async () => {
  const canvas = canvasRef.value
  if (!canvas) return
  try {
    await document.fonts?.ready
  } catch {
    // 字体未就绪时仍用回退衬线体绘制
  }
  engine = createInkGatherEngine(canvas, {
    compact: window.innerWidth < 768,
    reduced: props.reduced,
    getSafeZone: titleSafeZone,
  })
  if (props.phase === "gather") engine.startGather()
  if (props.phase === "idle") engine.startIdle()
  emit("ready")
})

onBeforeUnmount(() => {
  engine?.destroy()
  engine = null
})

watch(
  () => props.phase,
  (phase) => {
    if (!engine) return
    if (phase === "gather") engine.startGather()
    if (phase === "idle") engine.startIdle()
  },
)

defineExpose({
  pulse() {
    engine?.pulse()
  },
  dismissGather() {
    engine?.dismissGather()
  },
})
</script>

<style scoped>
.ink-gather {
  position: fixed;
  inset: 0;
  z-index: 3;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
