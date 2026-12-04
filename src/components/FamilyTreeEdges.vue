<template>
  <svg class="ft-svg" :width="canvas.w" :height="canvas.h" :viewBox="`0 0 ${canvas.w} ${canvas.h}`">
    <defs>
      <!-- refX = cx：圆心对准线终点，避免线头冒出圆外；下移靠路由 END_INSET -->
      <marker id="arr" markerWidth="10" markerHeight="8" refX="4" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="2.75" fill="var(--gm-ink-line, #8a939c)" />
      </marker>
      <marker id="arr-blood" markerWidth="10" markerHeight="8" refX="4" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="2.75" fill="var(--gm-path, #9a6b3f)" />
      </marker>
      <marker id="arr-adopted" markerWidth="10" markerHeight="8" refX="4" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="2.75" fill="var(--gm-relation, #5f7d72)" />
      </marker>
      <marker id="arr-hl" markerWidth="10" markerHeight="8" refX="4" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="2.75" fill="var(--gm-path, #9a6b3f)" />
      </marker>
    </defs>

    <!-- 水墨底笔：更宽、更淡 -->
    <path
      v-for="e in edges"
      :key="`${e.id}-ink`"
      :d="e.d"
      :stroke="e.isHighlighted ? 'var(--gm-path-soft, rgba(154, 107, 63, 0.2))' : e.softStroke"
      :stroke-width="e.isHighlighted ? 4.2 : e.softWidth"
      :stroke-dasharray="e.isHighlighted ? 'none' : e.dash || 'none'"
      :style="{ opacity: dimmed && !e.isHighlighted ? 0.18 : 0.55 }"
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
      marker-end="none"
    />

    <!-- 面笔 + 终点圆点 -->
    <path
      v-for="e in edges"
      :key="e.id"
      :d="e.d"
      :stroke="e.isHighlighted ? 'var(--gm-path, #9a6b3f)' : e.stroke"
      :stroke-width="e.isHighlighted ? 2.2 : e.width"
      :stroke-dasharray="e.isHighlighted ? 'none' : e.dash || 'none'"
      :marker-end="e.arrow ? `url(#${e.isHighlighted ? 'arr-hl' : e.markerId || 'arr'})` : 'none'"
      :style="{ opacity: dimmed && !e.isHighlighted ? 0.22 : 1 }"
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>

<script setup>
defineProps({
  canvas: { type: Object, required: true },
  edges: { type: Array, default: () => [] },
  dimmed: { type: Boolean, default: false },
});
</script>

<style scoped>
.ft-svg {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  overflow: visible;
}
</style>
