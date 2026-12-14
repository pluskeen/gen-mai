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
        ? '将删除本浏览器中的族谱、历史记录与同步标记，适合公共电脑。云端数据不受影响。协作树总会从本机移除。'
        : '仅退出账号。本人拥有的族谱会保留在本机；共享给我的协作树会从本机清除。' }}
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

/** 非 owner 协作树一律清本地并从列表移除 */
function clearCollaboratorTrees() {
  const collabIds = treeListStore.trees
    .filter((t) => t.myRole === 'editor')
    .map((t) => t.id)
  const activeWasCollab = collabIds.includes(treeListStore.activeTreeId)

  for (const id of collabIds) {
    treeListStore.deleteTree(id)
  }

  if (activeWasCollab) {
    if (treeListStore.activeTreeId) {
      treeStore.loadTree(treeListStore.activeTreeId)
    } else {
      treeStore.members.splice(0)
      treeStore.relationships.splice(0)
      treeStore.currentMember = null
    }
  }
}

async function confirmSignOut() {
  // 无论是否勾选「清除本机」，协作树都清本地
  clearCollaboratorTrees()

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
