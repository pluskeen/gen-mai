import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

export const useTreeListStore = defineStore('tree-list', () => {
  // 族谱元数据列表（不含成员数据，数据分开存在 localStorage）
  const trees       = ref([])   // [{ id, name, createdAt }]
  const activeTreeId = ref(null)

  const activeTree = computed(() =>
    trees.value.find(t => t.id === activeTreeId.value) ?? null
  )

  /** 生成一个不与现有族谱冲突的随机 id */
  function _genId() {
    return `tree_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  }

  /**
   * 新建族谱，返回新树 id
   */
  function createTree(name = '新建族谱') {
    const id = _genId()
    trees.value.push({ id, name: name.trim() || '新建族谱', createdAt: new Date().toISOString() })
    return id
  }

  /**
   * 重命名族谱
   */
  function renameTree(id, name) {
    const t = trees.value.find(t => t.id === id)
    if (t && name.trim()) t.name = name.trim()
  }

  /**
   * 删除族谱（同时清除对应 localStorage 数据）
   */
  function deleteTree(id) {
    trees.value = trees.value.filter(t => t.id !== id)
    localStorage.removeItem(`zu_pu_tree_${id}`)
    localStorage.removeItem(`zu_pu_history_${id}`)
    localStorage.removeItem(`zu_pu_cloud_ts_${id}`)
    // 如果删的是当前激活树，切到第一棵或置空
    if (activeTreeId.value === id) {
      activeTreeId.value = trees.value[0]?.id ?? null
    }
  }

  /**
   * 切换激活族谱
   */
  function switchTree(id) {
    if (trees.value.some(t => t.id === id)) {
      activeTreeId.value = id
    }
  }

  /**
   * 若 id 不存在则添加（用于合并云端族谱列表）
   */
  function addTreeIfAbsent(id, name, createdAt) {
    if (!trees.value.some(t => t.id === id)) {
      trees.value.push({ id, name, createdAt })
    }
  }

  /** 清空族谱列表与当前激活项（如登出后重置本地状态） */
  function resetAll() {
    trees.value = []
    activeTreeId.value = null
  }

  return {
    trees,
    activeTreeId,
    activeTree,
    createTree,
    renameTree,
    deleteTree,
    switchTree,
    addTreeIfAbsent,
    resetAll,
  }
}, { persist: true })
