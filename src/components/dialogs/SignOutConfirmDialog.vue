<template>
  <el-dialog
    :model-value="modelValue"
    title="退出登录"
    width="320px"
    align-center
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <el-checkbox v-model="signOutClearData">清除本地数据</el-checkbox>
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

// 对话框打开时重置勾选状态，与原「点击退出按钮即重置」的行为一致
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
    // 新建默认家谱，与首次进入行为一致
    const id = treeListStore.createTree('默认家谱')
    treeListStore.switchTree(id)
  }
  await authStore.signOut()
  emit('update:modelValue', false)
  ElMessage.info('已退出登录')
}
</script>
