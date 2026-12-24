import { normalizeMarriagePolicy } from '../config/relationTypes'
import { useTreeStore } from '../stores/treeStore'
import { useTreeListStore } from '../stores/treeListStore'
import { validateFamilyData } from '../utils/validators/index.js'

/**
 * 按 treeId 校验任意一棵树（不限当前激活树）。
 *
 * 规则仍然只有一套：validateFamilyData。本文件只负责「把某棵树的数据取出来」，
 * 不判断任何业务规则，供邀请协作这类「非编辑页」入口复用，
 * 避免每个入口各写一份取名 / 校验逻辑。
 *
 * 取数口径：
 *   - 该树已装载在内存（loadedTreeId 相同）→ 用内存，含尚未落盘的编辑
 *   - 否则 → 读 localStorage 落盘副本（树列表里点非激活树就是这种情况）
 */
export function useTreeValidation() {
  const treeStore = useTreeStore()
  const treeListStore = useTreeListStore()

  /** @returns {{ members: object[], relationships: object[] }} */
  function graphOf(treeId) {
    if (!treeId) return { members: [], relationships: [] }
    if (treeStore.loadedTreeId === treeId) {
      return {
        members: treeStore.members,
        relationships: treeStore.relationships,
      }
    }
    try {
      const raw = localStorage.getItem(`zu_pu_tree_${treeId}`)
      const data = raw ? JSON.parse(raw) : null
      return {
        members: Array.isArray(data?.members) ? data.members : [],
        relationships: Array.isArray(data?.relationships) ? data.relationships : [],
      }
    } catch {
      return { members: [], relationships: [] }
    }
  }

  /** 该树的婚姻制度；旧族谱无此字段时与编辑页一致，视为允许多段并存 */
  function marriagePolicyOf(treeId) {
    const tree = treeListStore.trees.find(t => t.id === treeId)
    return normalizeMarriagePolicy(tree?.marriagePolicy)
  }

  /**
   * 校验整棵树。
   * @param {string} treeId
   * @returns {{ errors: object[], warnings: object[], issues: object[] }}
   */
  function validateTree(treeId) {
    const { members, relationships } = graphOf(treeId)
    return validateFamilyData(members, relationships, {
      marriagePolicy: marriagePolicyOf(treeId),
    })
  }

  return { graphOf, marriagePolicyOf, validateTree }
}
