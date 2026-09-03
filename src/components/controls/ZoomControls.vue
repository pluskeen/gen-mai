<template>
  <div class="zoom-controls">
    <button class="zoom-btn" @click="emit('zoom-out')" title="缩小">
      <el-icon><Minus /></el-icon>
    </button>
    <span class="zoom-label" @dblclick="emit('reset-view')"
      >{{ Math.round(scale * 100) }}%</span
    >
    <button class="zoom-btn" @click="emit('zoom-in')" title="放大">
      <el-icon><Plus /></el-icon>
    </button>
    <div class="zoom-divider"></div>
    <button class="zoom-btn" @click="emit('fit-view')" title="适应屏幕">
      <el-icon><FullScreen /></el-icon>
    </button>
  </div>
</template>

<script setup>
defineProps({
  scale: { type: Number, default: 1 },
});
const emit = defineEmits(["zoom-in", "zoom-out", "reset-view", "fit-view"]);
</script>

<style scoped>
.zoom-controls {
  position: fixed;
  bottom: 24px;
  left: 24px;
  z-index: 100;
  display: flex;
  align-items: center;
  gap: 2px;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-radius: 9px;
  padding: 5px 8px;
  box-shadow: var(--gm-shadow-sm);
  border: 1px solid rgba(200, 196, 188, 0.6);
}

.zoom-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  border-radius: 6px;
  cursor: pointer;
  color: var(--gm-text-muted);
  font-size: 14px;
  transition:
    background 0.15s,
    color 0.15s;
}

.zoom-btn:hover {
  background: rgba(141, 168, 188, 0.15);
  color: var(--gm-text-primary);
}

.zoom-label {
  font-size: 12px;
  color: var(--gm-text-muted);
  min-width: 44px;
  text-align: center;
  cursor: default;
  font-variant-numeric: tabular-nums;
  user-select: none;
}

.zoom-label:hover {
  color: var(--gm-text-primary);
}

.zoom-divider {
  width: 1px;
  height: 18px;
  background: rgba(200, 196, 188, 0.7);
  margin: 0 4px;
}
</style>
