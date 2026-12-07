<template>
  <Transition name="kms-fade">
    <div v-if="treeStore.currentMember" class="kms-wrap">
      <el-radio-group
        class="kms-group"
        size="small"
        :model-value="treeStore.kinshipMode"
        @update:model-value="treeStore.setKinshipMode"
      >
        <el-radio-button value="default">通用</el-radio-button>
        <el-radio-button value="north">北方</el-radio-button>
        <el-radio-button value="guangdong">粤语</el-radio-button>
      </el-radio-group>
    </div>
  </Transition>
</template>

<script setup>
import { useTreeStore } from '../../stores/treeStore';

const treeStore = useTreeStore()
</script>

<style scoped>
.kms-wrap {
  position: fixed;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 200;
  display: flex;
  align-items: center;
  line-height: 1;
  background: rgba(243, 238, 228, 0.72);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  border-radius: 7px;
  padding: 2px;
  box-shadow: none;
  border: 1px solid rgba(196, 185, 168, 0.4);
}

.kms-group {
  --el-border-radius-base: 5px;
}

.kms-wrap :deep(.el-radio-button__inner) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 22px;
  padding: 0 8px;
  font-size: 12px;
  font-weight: 400;
  line-height: 1;
  color: var(--gm-text-muted);
  background: transparent;
  border-color: transparent;
  outline: none;
  box-shadow: none !important;
}

.kms-wrap :deep(.el-radio-button__inner:hover) {
  color: var(--gm-text-primary);
  background: transparent;
}

.kms-wrap :deep(.el-radio-button.is-active .el-radio-button__original-radio:not(:disabled) + .el-radio-button__inner) {
  color: var(--gm-text-primary);
  background-color: rgba(63, 92, 110, 0.1);
  border-color: transparent;
  box-shadow: none !important;
}

.kms-fade-enter-active,
.kms-fade-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.kms-fade-enter-from,
.kms-fade-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(8px);
}
</style>
