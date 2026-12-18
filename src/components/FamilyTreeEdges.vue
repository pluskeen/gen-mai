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
      <!-- 预览态端点：虚线边的圆点同色，避免箭头看起来仍是正式线 -->
      <marker id="arr-preview" markerWidth="10" markerHeight="8" refX="4" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="2.6" fill="var(--gm-preview, #6f8f78)" />
      </marker>
      <marker id="arr-preview-changed" markerWidth="10" markerHeight="8" refX="4" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="2.6" fill="var(--gm-preview-changed, #5a7285)" />
      </marker>
      <marker id="arr-preview-removed" markerWidth="10" markerHeight="8" refX="4" refY="4" markerUnits="userSpaceOnUse" orient="auto">
        <circle cx="4" cy="4" r="2.6" fill="var(--gm-preview-removed, #a97070)" />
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
      :style="{ opacity: dimmed && !e.isHighlighted ? 0.18 : previewOpacity(e, 0.55) }"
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
      :stroke="strokeOf(e)"
      :stroke-width="e.isHighlighted ? 2.2 : e.width"
      :stroke-dasharray="e.isHighlighted ? 'none' : e.dash || 'none'"
      :marker-end="e.arrow ? `url(#${markerOf(e)})` : 'none'"
      :style="{ opacity: dimmed && !e.isHighlighted ? 0.22 : previewOpacity(e, 1) }"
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
})

/** 预览态统一用虚线；颜色沿用 §8.5 语义（新增绿 / 修改墨青 / 待删除红） */
function strokeOf(e) {
  if (e.isHighlighted) return 'var(--gm-path, #9a6b3f)'
  if (e.previewState === 'removed') return 'var(--gm-preview-removed, #a97070)'
  if (e.previewState === 'changed') return 'var(--gm-preview-changed, #5a7285)'
  if (e.previewState) return 'var(--gm-preview, #6f8f78)'
  return e.stroke
}

function markerOf(e) {
  if (e.isHighlighted) return 'arr-hl'
  if (e.previewState === 'removed') return 'arr-preview-removed'
  if (e.previewState === 'changed') return 'arr-preview-changed'
  if (e.previewState) return 'arr-preview'
  return e.markerId || 'arr'
}

/** 待删除的边更淡：虚线 + 低透明度，读作「即将消失」而非「新加」 */
function previewOpacity(e, base) {
  if (e.previewState === 'removed') return base * 0.5
  return base
}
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
