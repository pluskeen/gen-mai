import { ref, watch } from 'vue'
import { validateFamilyData } from '../utils/dataValidator.js'

/** 成员/关系数据规范校验，输入变化后防抖重新校验 */
export function useDataValidation(treeStore, { delay = 300, getMarriagePolicy = () => undefined } = {}) {
  const validationResult = ref({ errors: [], warnings: [] })

  function runFullValidation() {
    validationResult.value = validateFamilyData(treeStore.members, treeStore.relationships, {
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

  return {
    validationResult,
    runFullValidation,
  }
}
