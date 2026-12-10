<template>
  <div class="layout-switcher">
    <button
      class="layout-switcher__cycle"
      type="button"
      title="切换视图样式"
      @click="cycleScheme"
    >
      <span class="layout-switcher__cycle-label">切换样式</span>
    </button>
    <div class="layout-switcher__name">{{ currentLabel }}</div>
  </div>
</template>

<script setup>
import { ElMessage } from "element-plus";
import { computed } from "vue";
import {
  findSchemeIndexById,
  VIEW_SCHEMES,
} from "../../config/viewSchemes";
import { useViewSchemeStore } from "../../stores/viewSchemeStore";

const viewSchemeStore = useViewSchemeStore();

const currentLabel = computed(
  () => viewSchemeStore.currentScheme?.label ?? "",
);

function cycleScheme() {
  const currentId = viewSchemeStore.schemeId;
  const currentIndex = findSchemeIndexById(currentId);
  const start = currentIndex >= 0 ? currentIndex + 1 : 0;
  const next = VIEW_SCHEMES[(start) % VIEW_SCHEMES.length];

  if (!next || next.id === currentId) {
    ElMessage.info("暂无其他可用样式");
    return;
  }

  viewSchemeStore.applyScheme(next);
}
</script>

<style scoped>
.layout-switcher {
  position: fixed;
  top: 84px;
  right: 20px;
  z-index: 99;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.layout-switcher__cycle {
  display: flex;
  align-items: center;
  min-width: 72px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(200, 196, 188, 0.6);
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  box-shadow: var(--gm-shadow-sm);
  color: var(--gm-text-primary);
  cursor: pointer;
  transition:
    background 0.12s,
    border-color 0.12s,
    color 0.12s;
}

.layout-switcher__cycle:hover {
  background: rgba(89, 140, 100, 0.1);
  border-color: rgba(74, 124, 87, 0.45);
}

.layout-switcher__cycle-label {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.layout-switcher__name {
  max-width: 96px;
  font-size: 11px;
  line-height: 1.2;
  color: var(--gm-text-muted, #7a756c);
  text-align: center;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  user-select: none;
}

@media (max-width: 900px) {
  .layout-switcher {
    top: 92px;
    right: 12px;
  }
}
</style>
