import { ref } from 'vue'

/** 批量选择模式：进入/退出选择模式，维护勾选的成员 id 集合 */
export function useSelectMode() {
  const selectMode = ref(false)
  const selectedIds = ref(new Set())

  function enterSelectMode() {
    selectMode.value = true
    selectedIds.value = new Set()
  }

  function exitSelectMode() {
    selectMode.value = false
    selectedIds.value = new Set()
  }

  function toggleSelectId(id) {
    const s = new Set(selectedIds.value)
    s.has(id) ? s.delete(id) : s.add(id)
    selectedIds.value = s
  }

  return {
    selectMode,
    selectedIds,
    enterSelectMode,
    exitSelectMode,
    toggleSelectId,
  }
}
