import { defineStore } from 'pinia'
import { ref } from 'vue'

/**
 * 变更审合面板的开关。
 *
 * 三个入口（顶栏状态条、协作面板、树列表「我的提交」）需要打开同一个面板，
 * 而 `publish` 只能有一个来源（Home 的 useCloudSync）。
 * 用这个极小的 store 做开关，把「谁来开」和「谁来发布」解耦，
 * 避免为了传 prop 把 publish 一路往下穿透。
 *
 * treeId 是「面板正在看的那棵树」，不一定等于 activeTreeId：
 * 从树列表直接打开另一棵树时不会切换激活树。
 */
export const useChangeReviewStore = defineStore('change-review', () => {
  const visible = ref(false)
  const treeId = ref(null)

  function open(id) {
    treeId.value = id ?? null
    visible.value = true
  }

  function close() {
    visible.value = false
  }

  function setVisible(next) {
    visible.value = Boolean(next)
  }

  return { visible, treeId, open, close, setVisible }
})
