import { describe, expect, it } from 'vitest'
import { checkDependencies } from '../../supabase/functions/tree-changes/checkDependencies.ts'

/**
 * 提交时的依赖校验：只判「包内自身一致性」。
 *
 * 曾经这里还校验「关系端点必须已存在于正式树」，但那是错的 ——
 * 提交是相对基线的全量差集、提交后基线推进，连续提交时第 2 包的关系
 * 完全可以合法地指向第 1 包新增、尚未审合的成员。见下方回归用例。
 */

function memberAdd(id) {
  return { kind: 'member_add', target_member_id: id, after: { id, name: `m${id}` } }
}

function memberDelete(id) {
  return { kind: 'member_delete', target_member_id: id, after: {} }
}

function relationAdd(memberId, relatedId) {
  return {
    kind: 'relation_add',
    target_relation_id: 99,
    after: { memberId, relatedId, relationType: 'child' },
  }
}

describe('checkDependencies · 跨包依赖必须放行', () => {
  /**
   * 关键回归：协作者连续添加两人。
   *   包 1：新增成员 2
   *   包 2：新增成员 3 + 关系 3→2
   * owner 尚未审合，成员 2 不在正式树、也不在包 2 内。
   * 这是最普通的操作，绝不能拦。
   */
  it('关系指向另一个待审包新增的成员 → 放行', () => {
    const pkg2 = [memberAdd(3), relationAdd(3, 2)]
    expect(checkDependencies(pkg2)).toEqual({ error: null })
  })

  it('关系指向正式树已有的成员 → 放行', () => {
    expect(checkDependencies([relationAdd(1, 2)])).toEqual({ error: null })
  })
})

describe('checkDependencies · 包内一致性', () => {
  it('关系指向同包删除的成员 → 拒绝', () => {
    const items = [memberDelete(2), relationAdd(1, 2)]
    expect(checkDependencies(items).error).toBe('关系指向了同包删除的成员')
  })

  it('同 id 既删又加 → 视为存在，放行', () => {
    const items = [memberDelete(2), memberAdd(2), relationAdd(1, 2)]
    expect(checkDependencies(items)).toEqual({ error: null })
  })

  it('关系两端相同 → 拒绝', () => {
    expect(checkDependencies([relationAdd(1, 1)]).error).toBe('关系两端不能是同一成员')
  })

  it('新增关系缺一端 → 拒绝', () => {
    expect(checkDependencies([relationAdd(1, null)]).error).toBe('新增关系缺少两端成员')
  })
})

describe('checkDependencies · relation_update 的端点可选', () => {
  /**
   * changeDiff 产出的 relation_update，after 是字段级差集，
   * 端点通常不在其中。若强制要求两端，所有「只改关系类型」的包都会被误拒。
   */
  it('只改 relationType（after 无端点）→ 放行', () => {
    const items = [
      { kind: 'relation_update', target_relation_id: 99, after: { relationType: 'parent' } },
    ]
    expect(checkDependencies(items)).toEqual({ error: null })
  })

  it('只改一端 → 放行', () => {
    const items = [{ kind: 'relation_update', target_relation_id: 99, after: { relatedId: 2 } }]
    expect(checkDependencies(items)).toEqual({ error: null })
  })
})
