<template>
  <!-- 右下角操作条：专注看图 +（非专注时）隐私/反馈 -->
  <div class="bottom-actions">
    <div
      class="ba-btn"
      :class="{ 'is-active': focusMode }"
      :title="focusMode ? '退出专注（Esc）' : '专注看图'"
      @click="emit('update:focusMode', !focusMode)"
    >
      <el-icon>
        <View v-if="focusMode" />
        <Hide v-else />
      </el-icon>
    </div>
    <SupportActions v-show="!focusMode" />
  </div>
</template>

<script setup>
import { Hide, View } from "@element-plus/icons-vue";
import SupportActions from "./SupportActions.vue";

defineProps({
  focusMode: { type: Boolean, default: false },
});
const emit = defineEmits(["update:focusMode"]);
</script>

<style scoped>
.bottom-actions {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 100;
  display: flex;
  flex-direction: row;
  gap: 8px;
}

.ba-btn {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-radius: 8px;
  border: 1px solid rgba(200, 196, 188, 0.6);
  box-shadow: var(--gm-shadow-sm);
  cursor: pointer;
  color: var(--gm-text-muted);
  transition:
    box-shadow 0.2s,
    background 0.2s,
    color 0.2s;
}

.ba-btn .el-icon {
  font-size: 16px;
}

.ba-btn:hover {
  background: var(--gm-card-hover);
  box-shadow: var(--gm-shadow-md);
  color: var(--gm-text-primary);
}

.ba-btn.is-active {
  color: var(--gm-male, #3f5c6e);
  border-color: rgba(63, 92, 110, 0.45);
  background: var(--gm-male-bg, #e8ece8);
}
</style>
