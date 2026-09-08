<template>
  <svg class="ft-svg" :width="canvas.w" :height="canvas.h" :viewBox="`0 0 ${canvas.w} ${canvas.h}`">
    <defs>
      <marker id="arr" markerWidth="10" markerHeight="8" refX="7" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="3" fill="#7096b5" />
      </marker>
      <marker id="arr-adopted" markerWidth="10" markerHeight="8" refX="7" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="3" fill="#5a8f82" />
      </marker>
      <marker id="arr-hl" markerWidth="10" markerHeight="8" refX="7" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="3" fill="#f97316" />
      </marker>
    </defs>
    <path
      v-for="e in edges"
      :key="e.id"
      :d="e.d"
      :stroke="e.isHighlighted ? '#f97316' : e.stroke"
      :stroke-width="e.isHighlighted ? 2.5 : e.width"
      :stroke-dasharray="e.isHighlighted ? 'none' : e.dash || 'none'"
      :marker-end="e.arrow ? `url(#${e.isHighlighted ? 'arr-hl' : e.markerId || 'arr'})` : 'none'"
      :style="{ opacity: dimmed && !e.isHighlighted ? 0.25 : 1 }"
      fill="none"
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
