<template>
  <el-dialog
    :model-value="modelValue"
    title="退出登录"
    width="340px"
    align-center
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <el-checkbox v-model="signOutClearData">同时清除本机族谱数据</el-checkbox>
    <p class="signout-hint">
      {{ signOutClearData
        ? '将删除本浏览器中的族谱、历史记录与同步标记，适合公共电脑。云端数据不受影响。'
        : '仅退出账号。本机数据会保留，下次登录可继续编辑或同步。' }}
    </p>
    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" @click="confirmSignOut">确认退出</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { ref, watch } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeStore } from '../../stores/treeStore'

const props = defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const authStore     = useAuthStore()
const treeListStore = useTreeListStore()
const treeStore     = useTreeStore()

const signOutClearData = ref(false)

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) signOutClearData.value = false
  },
)

async function confirmSignOut() {
  if (signOutClearData.value) {
    Object.keys(localStorage)
      .filter(k => k.startsWith('zu_pu_') || k === 'tree-list')
      .forEach(k => localStorage.removeItem(k))
    treeListStore.resetAll()
    treeStore.members.splice(0)
    treeStore.relationships.splice(0)
    treeStore.currentMember = null
    const id = treeListStore.createTree('默认家谱')
    treeListStore.switchTree(id)
  }
  await authStore.signOut()
  emit('update:modelValue', false)
  ElMessage.info('已退出登录')
}
</script>

<style scoped>
.signout-hint {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--gm-text-muted, #888);
}
</style>
