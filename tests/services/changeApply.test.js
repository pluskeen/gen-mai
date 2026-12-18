import { describe, expect, it } from 'vitest'
import { applyItems, detectConflicts, planClosure } from '../../src/services/changeApply.js'

function m(id, name) {
  return { id, name, gender: 'male', phones: [], attrs: {} }
}

function r(id, memberId, relatedId, relationType = 'child') {
  return { id, memberId, relatedId, relationType, attrs: {} }
}

function graph(members = [], relationships = [], titleAliases = {}) {
  return { members, relationships, titleAliases }
}

describe('planClosure · 依赖闭包', () => {
  it('接受删除成员时，连带该成员的全部关系删除', () => {
    const items = [
      { id: 'i1', kind: 'member_delete', targetMemberId: 1, before: { name: '甲' }, after: {}, status: 'pending' },
    ]
    const { planIds, implied, blocked } = planClosure({
      items,
      selectedIds: ['i1'],
      graph: graph([m(1, '甲'), m(2, '乙')], [r(10, 1, 2), r(11, 2, 1, 'spouse')]),
    })
    expect(planIds).toEqual(['i1'])
    expect(blocked).toEqual([])
    // 包里没有这两条关系删除，必须静默连带
    expect(implied.map(i => i.targetRelationId).sort()).toEqual([10, 11])
  })

  it('包里已有关系删除条目时，把它一起纳入计划而非 implied', () => {
    const items = [
      { id: 'i1', kind: 'member_delete', targetMemberId: 1, before: { name: '甲' }, after: {}, status: 'pending' },
      { id: 'i2', kind: 'relation_delete', targetRelationId: 10, before: {}, after: {}, status: 'pending' },
    ]
    const { planIds, implied } = planClosure({
      items,
      selectedIds: ['i1'],
      graph: graph([m(1, '甲'), m(2, '乙')], [r(10, 1, 2)]),
    })
    expect(planIds.sort()).toEqual(['i1', 'i2'])
    expect(implied).toEqual([])
  })

  it('依赖的关系删除已被拒绝时，阻止接受该成员删除', () => {
    const items = [
      { id: 'i1', kind: 'member_delete', targetMemberId: 1, before: { name: '甲' }, after: {}, status: 'pending' },
      { id: 'i2', kind: 'relation_delete', targetRelationId: 10, before: {}, after: {}, status: 'rejected' },
    ]
    const { blocked } = planClosure({
      items,
      selectedIds: ['i1'],
      graph: graph([m(1, '甲'), m(2, '乙')], [r(10, 1, 2)]),
    })
    expect(blocked).toHaveLength(1)
    expect(blocked[0].itemId).toBe(1)
    expect(blocked[0].reason).toContain('依赖')
  })

  it('接受新增关系时，连带纳入同包的新增成员', () => {
    const items = [
      { id: 'i1', kind: 'member_add', targetMemberId: 9, before: {}, after: { id: 9, name: '新' }, status: 'pending' },
      {
        id: 'i2',
        kind: 'relation_add',
        targetRelationId: 30,
        before: {},
        after: { memberId: 1, relatedId: 9, relationType: 'child' },
        status: 'pending',
      },
    ]
    const { planIds, blocked } = planClosure({
      items,
      selectedIds: ['i2'],
      graph: graph([m(1, '甲')]),
    })
    expect(planIds.sort()).toEqual(['i1', 'i2'])
    expect(blocked).toEqual([])
  })

  it('关系指向的成员既不在正式树也不在同包 → 阻止', () => {
    const items = [
      {
        id: 'i2',
        kind: 'relation_add',
        targetRelationId: 30,
        before: {},
        after: { memberId: 1, relatedId: 99, relationType: 'child' },
        status: 'pending',
      },
    ]
    const { blocked } = planClosure({ items, selectedIds: ['i2'], graph: graph([m(1, '甲')]) })
    expect(blocked).toHaveLength(1)
    expect(blocked[0].reason).toContain('不在正式树')
  })

  it('依赖的新增成员已被拒绝 → 阻止', () => {
    const items = [
      { id: 'i1', kind: 'member_add', targetMemberId: 9, before: {}, after: { id: 9 }, status: 'rejected' },
      {
        id: 'i2',
        kind: 'relation_add',
        targetRelationId: 30,
        before: {},
        after: { memberId: 1, relatedId: 9, relationType: 'child' },
        status: 'pending',
      },
    ]
    const { blocked } = planClosure({ items, selectedIds: ['i2'], graph: graph([m(1, '甲')]) })
    expect(blocked).toHaveLength(1)
  })

  it('忽略不存在的条目 id', () => {
    const { planIds } = planClosure({ items: [], selectedIds: ['nope'], graph: graph() })
    expect(planIds).toEqual([])
  })
})

describe('applyItems · 应用与冲突判定', () => {
  it('新增成员写入图', () => {
    const { graph: next, applied } = applyItems(graph([m(1, '甲')]), [
      { kind: 'member_add', targetMemberId: 2, before: {}, after: { id: 2, name: '乙', gender: 'female' } },
    ])
    expect(applied).toHaveLength(1)
    expect(next.members.map(x => x.name)).toEqual(['甲', '乙'])
  })

  it('修改成员只覆盖变化字段', () => {
    const { graph: next } = applyItems(graph([m(1, '甲')]), [
      { kind: 'member_update', targetMemberId: 1, before: { name: '甲' }, after: { name: '甲某' } },
    ])
    expect(next.members[0].name).toBe('甲某')
    expect(next.members[0].gender).toBe('male')
  })

  it('before 与当前值不一致 → 冲突，且不写入', () => {
    const { graph: next, conflicts } = applyItems(graph([m(1, '甲')]), [
      { kind: 'member_update', targetMemberId: 1, before: { name: '别的人' }, after: { name: '新人' } },
    ])
    expect(conflicts).toHaveLength(1)
    expect(next.members[0].name).toBe('甲')
  })

  it('当前值已等于 after → 判定为已应用（skipped），不算冲突', () => {
    const { skipped, conflicts } = applyItems(graph([m(1, '新名')]), [
      { kind: 'member_update', targetMemberId: 1, before: { name: '甲' }, after: { name: '新名' } },
    ])
    expect(skipped).toHaveLength(1)
    expect(conflicts).toEqual([])
  })

  it('删除成员同时清掉相关关系', () => {
    const { graph: next } = applyItems(
      graph([m(1, '甲'), m(2, '乙')], [r(10, 1, 2)]),
      [{ kind: 'member_delete', targetMemberId: 1, before: { name: '甲' }, after: {} }],
    )
    expect(next.members.map(x => x.id)).toEqual([2])
    expect(next.relationships).toEqual([])
  })

  it('删除成员时姓名已变 → 冲突', () => {
    const { conflicts } = applyItems(graph([m(1, '改名了')]), [
      { kind: 'member_delete', targetMemberId: 1, before: { name: '甲' }, after: {} },
    ])
    expect(conflicts).toHaveLength(1)
  })

  it('新增关系两端必须存在', () => {
    const { conflicts } = applyItems(graph([m(1, '甲')]), [
      {
        kind: 'relation_add',
        targetRelationId: 30,
        before: {},
        after: { id: 30, memberId: 1, relatedId: 99, relationType: 'child' },
      },
    ])
    expect(conflicts).toHaveLength(1)
  })

  it('按固定顺序应用，新增成员先于新增关系', () => {
    const { graph: next } = applyItems(graph(), [
      {
        kind: 'relation_add',
        targetRelationId: 30,
        before: {},
        after: { id: 30, memberId: 1, relatedId: 2, relationType: 'child' },
      },
      { kind: 'member_add', targetMemberId: 1, before: {}, after: { id: 1, name: '甲' } },
      { kind: 'member_add', targetMemberId: 2, before: {}, after: { id: 2, name: '乙' } },
    ])
    expect(next.members).toHaveLength(2)
    expect(next.relationships).toHaveLength(1)
  })

  it('implied 关系删除即使包里没有对应条目也会执行', () => {
    const { graph: next } = applyItems(
      graph([m(1, '甲'), m(2, '乙')], [r(10, 1, 2), r(11, 1, 2, 'spouse')]),
      [{ kind: 'member_delete', targetMemberId: 1, before: { name: '甲' }, after: {} }],
      { implied: [{ kind: 'relation_delete', targetRelationId: 11 }] },
    )
    expect(next.relationships).toEqual([])
  })

  it('别名新增与移除', () => {
    const { graph: next } = applyItems(graph([], [], { a: '甲' }), [
      { kind: 'alias_update', before: { code: 'a', value: '甲' }, after: { code: 'a', value: null } },
      { kind: 'alias_update', before: { code: 'b', value: null }, after: { code: 'b', value: '乙' } },
    ])
    expect(next.titleAliases).toEqual({ b: '乙' })
  })

  it('不修改传入的图（纯函数）', () => {
    const source = graph([m(1, '甲')])
    applyItems(source, [
      { kind: 'member_add', targetMemberId: 2, before: {}, after: { id: 2, name: '乙' } },
    ])
    expect(source.members).toHaveLength(1)
  })
})

describe('detectConflicts · 勾选前的预判', () => {
  it('成员已被删除 → 提示正式版已没有该成员', () => {
    const problems = detectConflicts(
      [{ id: 'i1', kind: 'member_update', targetMemberId: 9, before: { name: '甲' }, after: { name: '乙' } }],
      graph([m(1, '甲')]),
    )
    expect(problems).toEqual([{ itemId: 'i1', reason: '正式版已没有该成员' }])
  })

  it('字段已被改过 → 提示正式版已改动', () => {
    const problems = detectConflicts(
      [{ id: 'i1', kind: 'member_update', targetMemberId: 1, before: { name: '甲' }, after: { name: '乙' } }],
      graph([m(1, '别的名字')]),
    )
    expect(problems).toEqual([{ itemId: 'i1', reason: '正式版已改动' }])
  })

  it('已应用过视为无冲突', () => {
    expect(
      detectConflicts(
        [{ id: 'i1', kind: 'member_update', targetMemberId: 1, before: { name: '甲' }, after: { name: '乙' } }],
        graph([m(1, '乙')]),
      ),
    ).toEqual([])
  })

  it('新增成员内容已存在（重放）→ 不算冲突', () => {
    expect(
      detectConflicts(
        [{ id: 'i1', kind: 'member_add', targetMemberId: 1, before: {}, after: { id: 1, name: '甲' } }],
        graph([m(1, '甲')]),
      ),
    ).toEqual([])
  })

  it('新增成员 id 被占但内容不同 → 仍判冲突', () => {
    expect(
      detectConflicts(
        [{ id: 'i1', kind: 'member_add', targetMemberId: 1, before: {}, after: { id: 1, name: '新人' } }],
        graph([m(1, '甲')]),
      ),
    ).toEqual([{ itemId: 'i1', reason: '正式版已有该成员' }])
  })

  it('删除成员时成员已不存在（重放）→ 不算冲突', () => {
    expect(
      detectConflicts(
        [{ id: 'i1', kind: 'member_delete', targetMemberId: 9, before: { name: '甲' }, after: {} }],
        graph([m(1, '甲')]),
      ),
    ).toEqual([])
  })

  it('删除关系时关系已不存在（重放）→ 不算冲突', () => {
    expect(
      detectConflicts(
        [{ id: 'i1', kind: 'relation_delete', targetRelationId: 5, before: {}, after: {} }],
        graph([m(1, '甲')]),
      ),
    ).toEqual([])
  })

  it('新增关系端点缺失 → 提示', () => {
    expect(
      detectConflicts(
        [
          {
            id: 'i1',
            kind: 'relation_add',
            targetRelationId: 30,
            before: {},
            after: { memberId: 1, relatedId: 99, relationType: 'child' },
          },
        ],
        graph([m(1, '甲')]),
      ),
    ).toEqual([{ itemId: 'i1', reason: '关系指向的成员不在正式树中' }])
  })

  /** alias_update 与成员字段同样按 before 判定，不能静默覆盖正式版 */
  it('称谓已被改过 → 提示正式版已改动', () => {
    expect(
      detectConflicts(
        [{ id: 'i1', kind: 'alias_update', before: { code: 'a', value: '甲' }, after: { code: 'a', value: '乙' } }],
        graph([], [], { a: '别的称谓' }),
      ),
    ).toEqual([{ itemId: 'i1', reason: '正式版已改动' }])
  })

  it('称谓与 before 一致 → 无冲突', () => {
    expect(
      detectConflicts(
        [{ id: 'i1', kind: 'alias_update', before: { code: 'a', value: '甲' }, after: { code: 'a', value: '乙' } }],
        graph([], [], { a: '甲' }),
      ),
    ).toEqual([])
  })

  it('称谓当前值已等于 after → 已应用，不算冲突', () => {
    expect(
      detectConflicts(
        [{ id: 'i1', kind: 'alias_update', before: { code: 'a', value: '甲' }, after: { code: 'a', value: '乙' } }],
        graph([], [], { a: '乙' }),
      ),
    ).toEqual([])
  })
})

describe('applyItems · alias_update 冲突', () => {
  it('正式版称谓已被改过 → 归入 conflicts，不覆盖', () => {
    const source = graph([], [], { a: '别人改的' })
    const next = applyItems(source, [
      { id: 'i1', kind: 'alias_update', before: { code: 'a', value: '甲' }, after: { code: 'a', value: '乙' } },
    ])
    expect(next.conflicts).toHaveLength(1)
    expect(next.applied).toHaveLength(0)
    expect(next.graph.titleAliases.a).toBe('别人改的')
  })

  it('称谓与 before 一致 → 正常写入', () => {
    const next = applyItems(graph([], [], { a: '甲' }), [
      { id: 'i1', kind: 'alias_update', before: { code: 'a', value: '甲' }, after: { code: 'a', value: '乙' } },
    ])
    expect(next.applied).toHaveLength(1)
    expect(next.graph.titleAliases.a).toBe('乙')
  })
})

describe('detectConflicts · 同包新增成员', () => {
  it('同包 member_add 补齐端点时不应判冲突', () => {
    const items = [
      { id: 'a', kind: 'member_add', targetMemberId: 2, before: {}, after: { id: 2, name: '乙' }, status: 'pending' },
      { id: 'b', kind: 'relation_add', targetRelationId: 30, before: {}, after: { memberId: 1, relatedId: 2, relationType: 'child' }, status: 'pending' },
    ]
    const source = graph([m(1, '甲')])

    const { planIds, blocked } = planClosure({ items, selectedIds: ['a', 'b'], graph: source })
    expect(blocked).toEqual([])
    expect(planIds.sort()).toEqual(['a', 'b'])

    const planned = items.filter(it => planIds.includes(it.id))
    expect(detectConflicts(planned, source)).toEqual([])
  })

  it('端点既不在正式树也不在同批 member_add → 仍判冲突', () => {
    const items = [
      { id: 'b', kind: 'relation_add', targetRelationId: 30, before: {}, after: { memberId: 1, relatedId: 99, relationType: 'child' }, status: 'pending' },
    ]
    const source = graph([m(1, '甲')])
    expect(detectConflicts(items, source)).toEqual([
      { itemId: 'b', reason: '关系指向的成员不在正式树中' },
    ])
  })
})
