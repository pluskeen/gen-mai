import { describe, expect, it } from 'vitest'
import {
  buildMergedGraph,
  buildMergePlan,
  collides,
  graphsEqual,
  itemAnchor,
} from '../../src/services/changeMerge.js'

function m(id, name, extra = {}) {
  return { id, name, gender: 'male', phones: [], attrs: {}, ...extra }
}

function r(id, memberId, relatedId, relationType = 'child') {
  return { id, memberId, relatedId, relationType, attrs: {} }
}

function graph(members = [], relationships = [], titleAliases = {}) {
  return { members, relationships, titleAliases }
}

const BASE = graph([m(1, '甲'), m(2, '乙')], [r(10, 1, 2)])

describe('itemAnchor · 作用点', () => {
  it('同一成员的同一字段改动锚点相同', () => {
    expect(
      itemAnchor({ kind: 'member_update', targetMemberId: 1, before: { name: '甲' }, after: { name: '乙' } }),
    ).toBe(itemAnchor({ kind: 'member_update', targetMemberId: 1, before: { name: '甲' }, after: { name: '丙' } }))
  })

  it('同一成员不同字段锚点不同', () => {
    const a = itemAnchor({ kind: 'member_update', targetMemberId: 1, after: { name: '乙' } })
    const b = itemAnchor({ kind: 'member_update', targetMemberId: 1, after: { notes: '乙' } })
    expect(a).not.toBe(b)
  })

  it('别名按 code 定锚点', () => {
    expect(itemAnchor({ kind: 'alias_update', after: { code: 'father', value: '父亲' } }))
      .toBe('alias_update|father')
  })
})

describe('collides · 相撞判定', () => {
  it('同一成员的不同字段也算相撞（宁可多问一次）', () => {
    expect(
      collides(
        { kind: 'member_update', targetMemberId: 1, after: { name: '乙' } },
        { kind: 'member_update', targetMemberId: 1, after: { notes: 'x' } },
      ),
    ).toBe(true)
  })

  it('不同成员不相撞', () => {
    expect(
      collides(
        { kind: 'member_update', targetMemberId: 1, after: { name: '乙' } },
        { kind: 'member_update', targetMemberId: 2, after: { name: '丙' } },
      ),
    ).toBe(false)
  })

  it('关系端点成员与成员改动相撞', () => {
    expect(
      collides(
        { kind: 'relation_add', after: { memberId: 1, relatedId: 2, relationType: 'child' } },
        { kind: 'member_update', targetMemberId: 2, after: { name: '丙' } },
      ),
    ).toBe(true)
  })

  it('同名别名相撞，不同名不相撞', () => {
    expect(
      collides(
        { kind: 'alias_update', after: { code: 'father', value: '父亲' } },
        { kind: 'alias_update', after: { code: 'father', value: '爸爸' } },
      ),
    ).toBe(true)
    expect(
      collides(
        { kind: 'alias_update', after: { code: 'father', value: '父亲' } },
        { kind: 'alias_update', after: { code: 'mother', value: '母亲' } },
      ),
    ).toBe(false)
  })
})

describe('buildMergePlan', () => {
  it('云端改了甲、我改了乙 → 无冲突，各自保留', () => {
    const cloud = graph([m(1, '甲改'), m(2, '乙')], [r(10, 1, 2)])
    const local = graph([m(1, '甲'), m(2, '乙改')], [r(10, 1, 2)])
    const plan = buildMergePlan({ base: BASE, cloud, local })
    expect(plan.cloudItems).toHaveLength(1)
    expect(plan.myItems).toHaveLength(1)
    expect(plan.conflicts).toEqual([])
    expect(plan.autoKeep).toHaveLength(1)
  })

  it('同一成员两边都改 → 冲突', () => {
    const cloud = graph([m(1, '云端名'), m(2, '乙')], [r(10, 1, 2)])
    const local = graph([m(1, '我的名'), m(2, '乙')], [r(10, 1, 2)])
    const plan = buildMergePlan({ base: BASE, cloud, local })
    expect(plan.conflicts).toHaveLength(1)
    expect(plan.autoKeep).toEqual([])
  })

  it('我什么都没改时 cloudOnly 列出云端的全部改动', () => {
    const cloud = graph([m(1, '甲改'), m(2, '乙')], [r(10, 1, 2)])
    const plan = buildMergePlan({ base: BASE, cloud, local: BASE })
    expect(plan.myItems).toEqual([])
    expect(plan.cloudOnly).toHaveLength(1)
  })

  it('云端没改时我的改动全部自动保留', () => {
    const local = graph([m(1, '甲改'), m(2, '乙')], [r(10, 1, 2)])
    const plan = buildMergePlan({ base: BASE, cloud: BASE, local })
    expect(plan.conflicts).toEqual([])
    expect(plan.autoKeep).toHaveLength(1)
  })
})

describe('buildMergedGraph', () => {
  it('以云端为底，叠加「保留我的」条目', () => {
    const cloud = graph([m(1, '云端名'), m(2, '乙')], [r(10, 1, 2)])
    const merged = buildMergedGraph(cloud, [
      { kind: 'member_update', targetMemberId: 2, before: { name: '乙' }, after: { name: '我的乙' } },
    ])
    expect(merged.members.map(x => x.name)).toEqual(['云端名', '我的乙'])
  })

  it('保留我的新增成员', () => {
    const merged = buildMergedGraph(BASE, [
      { kind: 'member_add', targetMemberId: 9, before: {}, after: { id: 9, name: '新人' } },
    ])
    expect(merged.members.map(x => x.id)).toContain(9)
  })

  it('保留我的删除成员时连带清关系', () => {
    const merged = buildMergedGraph(BASE, [
      { kind: 'member_delete', targetMemberId: 1, before: { name: '甲' }, after: {} },
    ])
    expect(merged.members.map(x => x.id)).toEqual([2])
    expect(merged.relationships).toEqual([])
  })

  it('保留我的关系新增', () => {
    const merged = buildMergedGraph(BASE, [
      { kind: 'relation_add', targetRelationId: 30, before: {}, after: { id: 30, memberId: 2, relatedId: 1, relationType: 'spouse' } },
    ])
    expect(merged.relationships).toHaveLength(2)
  })

  it('不修改传入的云端图', () => {
    const cloud = graph([m(1, '甲')])
    buildMergedGraph(cloud, [
      { kind: 'member_update', targetMemberId: 1, before: { name: '甲' }, after: { name: '乙' } },
    ])
    expect(cloud.members[0].name).toBe('甲')
  })
})

describe('graphsEqual', () => {
  it('内容相同（key 顺序不同）判为相等', () => {
    expect(graphsEqual(graph([m(1, '甲')]), graph([m(1, '甲')]))).toBe(true)
  })

  it('任一处不同判为不等', () => {
    expect(graphsEqual(graph([m(1, '甲')]), graph([m(1, '乙')]))).toBe(false)
    expect(graphsEqual(graph([], [], { a: '1' }), graph([], [], { a: '2' }))).toBe(false)
  })
})
