import { ref, watch } from 'vue'
import { validateFamilyData } from '../utils/validators/index.js'
import { useChangeReviewStore } from '../stores/changeReviewStore'

/** 成员/关系数据规范校验，输入变化后防抖重新校验 */
export function useDataValidation(treeStore, { delay = 300, getMarriagePolicy = () => undefined } = {}) {
  const validationResult = ref({ errors: [], warnings: [] })
  const changeReviewStore = useChangeReviewStore()

  /**
   * 校验用的图：预览中（§8.3.1）改用预览前的正式副本。
   * 预览是临时展示态，不该在徽标上冒出「空姓名」这类结构性错误，
   * 取消预览后图一还原，校验结论也不会莫名其妙地跳变。
   */
  function graphToValidate() {
    const id = treeStore.loadedTreeId
    const preview = id ? changeReviewStore.previewFor(id) : null
    if (preview?.snapshot) {
      return { members: preview.snapshot.members, relationships: preview.snapshot.relationships }
    }
    return { members: treeStore.members, relationships: treeStore.relationships }
  }

  function runFullValidation() {
    const { members, relationships } = graphToValidate()
    validationResult.value = validateFamilyData(members, relationships, {
      marriagePolicy: getMarriagePolicy(),
    })
  }

  let timer = null
  function scheduleValidation() {
    clearTimeout(timer)
    timer = setTimeout(runFullValidation, delay)
  }

  watch(
    [() => treeStore.members, () => treeStore.relationships],
    scheduleValidation,
    { deep: true }
  )
  watch(getMarriagePolicy, scheduleValidation)

  // 预览进入 / 退出：立即按新口径重算，不等 300ms 防抖，
  // 否则徽标会短暂反映「预览图」的错误数量。
  watch(
    () => changeReviewStore.previewTreeId,
    () => runFullValidation(),
    { flush: 'sync' },
  )

  return {
    validationResult,
    runFullValidation,
  }
}
