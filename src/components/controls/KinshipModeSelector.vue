<template>
  <Transition name="kms-fade">
    <div v-if="treeStore.currentMember" class="kms-wrap">
      <el-radio-group :model-value="treeStore.kinshipMode" @update:model-value="treeStore.setKinshipMode">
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
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 200;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-radius: 10px;
  padding: 6px 10px;
  box-shadow: var(--gm-shadow-md);
  border: 1px solid rgba(200, 196, 188, 0.6);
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
