<template>
  <div class="layout-switcher">
    <div class="layout-switcher__row">
      <span class="layout-switcher__label">布局</span>
      <div class="layout-switcher__group">
        <button
          v-for="mode in layoutModes"
          :key="mode.value"
          class="layout-switcher__btn"
          :class="{ active: layoutMode === mode.value, disabled: !isModeAvailable(mode.value) }"
          :disabled="!isModeAvailable(mode.value)"
          :title="isModeAvailable(mode.value) ? '' : '当前不可用'"
          @click="handleLayoutSwitch(mode.value)"
        >
          {{ mode.label }}
        </button>
      </div>
    </div>

    <div class="layout-switcher__row">
      <span class="layout-switcher__label">线条</span>
      <div class="layout-switcher__group">
        <button
          v-for="style in edgeStyles"
          :key="style.value"
          class="layout-switcher__btn"
          :class="{ active: isEdgeStyleActive(style.value) }"
          @click="handleEdgeStyleSwitch(style.value)"
        >
          {{ style.label }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ElMessage } from "element-plus";
import { computed } from "vue";
import { LAYOUT_MODE_OPTIONS } from "../../config/layoutModes";
import { EdgeStyle, EDGE_STYLE_OPTIONS } from "../../config/edgeStyles";
import { isLayoutModeAvailable } from "../../diagram";
import { useTreeStore } from "../../stores/treeStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { useEdgeStore } from "../../stores/edgeStore";

const layoutStore = useLayoutStore();
const treeStore = useTreeStore();
const edgeStore = useEdgeStore();

const layoutMode = computed(() => layoutStore.layoutMode);
const layoutModes = LAYOUT_MODE_OPTIONS;

const edgeStyle = computed(() => edgeStore.edgeStyle);
const edgeStyles = EDGE_STYLE_OPTIONS;

function isModeAvailable(mode) {
  return isLayoutModeAvailable(mode, {
    currentMemberId: treeStore.currentMember?.id ?? null,
  });
}

function handleLayoutSwitch(mode) {
  if (!isModeAvailable(mode)) {
    ElMessage.info("当前布局暂不可用");
    return;
  }
  if (layoutMode.value === mode) return;
  layoutStore.setLayoutMode(mode);
  const modeLabel = layoutModes.find((item) => item.value === mode)?.label ?? mode;
  ElMessage.success(`已切换为${modeLabel}`);
}

// AUTO 是内部默认值，视觉上等同曲线，因此曲线按钮在 AUTO 下也应显示为选中
function isEdgeStyleActive(value) {
  if (edgeStyle.value === value) return true;
  return edgeStyle.value === EdgeStyle.AUTO && value === EdgeStyle.CURVE;
}

function handleEdgeStyleSwitch(style) {
  if (isEdgeStyleActive(style)) return;
  edgeStore.setEdgeStyle(style);
  const styleLabel = edgeStyles.find((item) => item.value === style)?.label ?? style;
  ElMessage.success(`已切换为${styleLabel}`);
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
  gap: 6px;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  padding: 8px 10px;
  border-radius: 10px;
  box-shadow: var(--gm-shadow-sm);
  border: 1px solid rgba(200, 196, 188, 0.6);
}

.layout-switcher__row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.layout-switcher__label {
  flex: none;
  width: 28px;
  font-size: 12px;
  color: var(--gm-text-muted);
  letter-spacing: 0.04em;
}

.layout-switcher__group {
  display: flex;
  gap: 4px;
}

.layout-switcher__btn {
  border: 1px solid rgba(200, 196, 188, 0.8);
  background: rgba(255, 255, 255, 0.72);
  color: var(--gm-text-primary);
  border-radius: 8px;
  padding: 5px 10px;
  text-align: center;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s, color 0.12s;
}

.layout-switcher__btn.disabled {
  color: var(--gm-text-muted);
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(200, 196, 188, 0.5);
  cursor: not-allowed;
}

.layout-switcher__btn:disabled:hover {
  background: rgba(0, 0, 0, 0.03);
}

.layout-switcher__btn:hover {
  background: rgba(89, 140, 100, 0.08);
}

.layout-switcher__btn.active {
  border-color: rgba(74, 124, 87, 0.45);
  background: rgba(89, 140, 100, 0.15);
  color: #3f6a49;
  font-weight: 600;
}

@media (max-width: 900px) {
  .layout-switcher {
    top: 92px;
    right: 12px;
  }
}
</style>
