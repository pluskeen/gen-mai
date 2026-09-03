<template>
  <Transition name="un-slide">
    <div v-if="visible" class="update-notice">
      <div class="un-header">
        <span class="un-badge">NEW</span>
        <span class="un-title">根脉已更新</span>
        <span class="un-version">v{{ info.version }}</span>
        <span class="un-date">{{ info.date }}</span>
      </div>

      <ul class="un-list">
        <li
          v-for="(item, i) in info.changelog"
          :key="i"
          class="un-item"
          :class="`un-item--${item.type}`"
        >
          <span class="un-dot" />
          {{ item.text }}
        </li>
      </ul>

      <div class="un-footer">
        <el-button type="primary" size="small" @click="emit('dismiss')">知道了</el-button>
      </div>
    </div>
  </Transition>
</template>

<script setup>
defineProps({
  visible: { type: Boolean, default: false },
  info:    { type: Object,  required: true },
})
const emit = defineEmits(['dismiss'])
</script>

<style scoped>
.update-notice {
  position: fixed;
  right: 24px;
  bottom: 72px;  /* BottomActions 高度(32px) + 间距(16px) + 原bottom(24px) */
  width: 280px;
  background: var(--gm-card);
  border: 1px solid var(--gm-border);
  border-radius: 12px;
  box-shadow: var(--gm-shadow-md);
  z-index: 9999;
  overflow: hidden;
}

.un-header {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid rgba(200, 196, 188, 0.5);
}

.un-badge {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: #fff;
  background: var(--gm-male);
  border-radius: 4px;
  padding: 1px 5px;
  flex-shrink: 0;
}

.un-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-text-primary);
  flex: 1;
}

.un-version {
  font-size: 12px;
  color: var(--gm-male);
  font-weight: 600;
}

.un-date {
  font-size: 11px;
  color: var(--gm-text-muted);
}

.un-list {
  list-style: none;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 180px;
  overflow-y: auto;
}

.un-item {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  font-size: 12px;
  color: var(--gm-text-primary);
  line-height: 1.5;
}

.un-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
  margin-top: 4px;
}

.un-item--feature .un-dot { background: var(--gm-male); }
.un-item--fix     .un-dot { background: #c0504d; }
.un-item--improve .un-dot { background: var(--gm-relation); }

.un-footer {
  padding: 8px 14px 12px;
  display: flex;
  justify-content: flex-end;
}

/* 进入动画：右下角滑入 */
.un-slide-enter-active,
.un-slide-leave-active {
  transition: opacity 0.25s, transform 0.25s;
}
.un-slide-enter-from,
.un-slide-leave-to {
  opacity: 0;
  transform: translateY(16px);
}
</style>
