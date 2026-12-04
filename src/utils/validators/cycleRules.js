import { CHILD_TYPES, PARENT_FIRST_TYPES } from '../../config/relationTypes'

/** 亲子环路 E4 */

export function checkCycleRules(ctx, members, relationships) {
  const { pushIssue } = ctx

  // ── E4：亲子关系构成环路（仅 CHILD_TYPES，DFS） ──────────
  const childToParents = new Map() // childId -> Set<parentId>
  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType)) continue
    let parentId, childId
    if (PARENT_FIRST_TYPES.has(r.relationType)) {
      parentId = r.memberId
      childId  = r.relatedId
    } else {
      parentId = r.relatedId
      childId  = r.memberId
    }
    if (!childToParents.has(childId)) childToParents.set(childId, new Set())
    childToParents.get(childId).add(parentId)
  }

  const visited  = new Set()
  const onStack  = new Set()
  const reported = new Set()

  function dfs(id) {
    if (onStack.has(id)) return true   // 发现环
    if (visited.has(id)) return false
    visited.add(id)
    onStack.add(id)
    const parents = childToParents.get(id) ?? []
    for (const parentId of parents) {
      if (dfs(parentId) && !reported.has(id)) {
        reported.add(id)
        pushIssue({
          code: 'E4',
          severity: 'error',
          category: 'cycle',
          memberId: id,
          message: '亲子关系存在环路',
          detail: '检测到成员出现在自己的祖先路径中。',
          suggestion: '请检查该成员及其直系关系，删除导致回路的关系。',
        })
      }
    }
    onStack.delete(id)
    return false
  }

  for (const m of members) {
    if (!visited.has(m.id)) dfs(m.id)
  }
}
