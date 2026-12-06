<template>
  <div class="stats-panel" v-if="members.length > 0">
    <div class="stats-row">
      <span class="stats-label">总人数</span>
      <span class="stats-value">{{ stats.total }}</span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">男 / 女</span>
      <span class="stats-value">
        <span class="val-male">{{ stats.male }}</span>
        <span class="val-sep"> / </span>
        <span class="val-female">{{ stats.female }}</span>
      </span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">传承代数</span>
      <span class="stats-value">{{ stats.generations }} 代</span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">婚姻对数</span>
      <span class="stats-value" :title="stats.marriageDetail">{{ stats.couples }} 对</span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">平均子女</span>
      <span class="stats-value">{{ stats.avgChildren }} 人</span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">涉及姓氏</span>
      <span class="stats-value surnames-val" :title="stats.surnameList">{{ stats.surnames }} 姓</span>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { computeTreeStats } from '../../utils/treeStats'

const props = defineProps({
  members:       { type: Array, default: () => [] },
  relationships: { type: Array, default: () => [] },
})

const stats = computed(() => computeTreeStats(props.members, props.relationships))
</script>

<style scoped>
.stats-panel {
  position: fixed;
  bottom: 76px;
  right: 24px;
  z-index: 100;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-radius: 10px;
  padding: 12px 16px;
  box-shadow: var(--gm-shadow-sm);
  border: 1px solid rgba(200, 196, 188, 0.6);
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 130px;
}

.stats-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 18px;
}

.stats-label {
  font-size: 12px;
  color: var(--gm-text-muted);
  white-space: nowrap;
}

.stats-value {
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-text-primary);
  font-variant-numeric: tabular-nums;
}

.val-male   { color: var(--gm-male); }
.val-female { color: var(--gm-female); }
.val-sep    { color: var(--gm-text-muted); font-weight: 400; }

.surnames-val {
  cursor: default;
  max-width: 80px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: inline-block;
}

.stats-divider {
  height: 1px;
  background: rgba(200, 196, 188, 0.5);
  margin: 0 -2px;
}
</style>
