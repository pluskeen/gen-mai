import { describe, expect, it } from 'vitest'
import { diffGraphs, MEMBER_FIELDS, stableKey } from '../../src/services/changeDiff.js'

function graph(members = [], relationships = [], titleAliases = {}) {
  return { members, relationships, titleAliases }
}

function member(overrides = {}) {
  return {
    id: 1,
    name: '张三',
    gender: 'male',
    birthDate: '',
    deathDate: '',
    birthDateLunar: '',
    deathDateLunar: '',
    isDeceased: false,
    avatar: '',
    phones: [],
    notes: '',
    isSpouseMember: false,
    attrs: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function relation(overrides = {}) {
  return {
    id: 100,
    memberId: 1,
    relatedId: 2,
    relationType: 'child',
    attrs: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('stableKey · 值比较不受 key 顺序影响', () => {
  it('对象 key 顺序不同视为相同', () => {
    expect(stableKey({ a: 1, b: 2 })).toBe(stableKey({ b: 2, a: 1 }))
  })

  it('null 与 undefined 归一为同一值', () => {
    expect(stableKey(null)).toBe(stableKey(undefined))
  })
})

describe('diffGraphs · 无变化', () => {
  it('完全相同的图产出空 diff', () => {
    const base = graph([member()], [relation()])
    const working = graph([member()], [relation()])
    expect(diffGraphs(base, working)).toEqual([])
  })

  it('只改 updatedAt 不算变化（每台设备每次保存都会变）', () => {
    const base = graph([member()])
    const working = graph([member({ updatedAt: '2026-06-01T00:00:00.000Z' })])
    expect(diffGraphs(base, working)).toEqual([])
  })
})

describe('diffGraphs · 成员', () => {
  it('新增成员产出一条 member_add，after 带 id 与全部字段', () => {
    const items = diffGraphs(graph(), graph([member()]))
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('member_add')
    expect(items[0].targetMemberId).toBe(1)
    expect(items[0].before).toEqual({})
    expect(items[0].after.name).toBe('张三')
    expect(items[0].after.id).toBe(1)
    // 时间戳不参与
    expect(items[0].after.updatedAt).toBeUndefined()
    expect(items[0].after.createdAt).toBeUndefined()
  })

  it('改多个字段合并为一条 member_update，只放变化字段', () => {
    const items = diffGraphs(
      graph([member()]),
      graph([member({ name: '张三丰', notes: '改过' })]),
    )
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('member_update')
    expect(items[0].before).toEqual({ name: '张三', notes: '' })
    expect(items[0].after).toEqual({ name: '张三丰', notes: '改过' })
  })

  it('删除成员产出一条 member_delete，before 带名字', () => {
    const items = diffGraphs(graph([member()]), graph())
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('member_delete')
    expect(items[0].before.name).toBe('张三')
    expect(items[0].after).toEqual({})
  })

  it('手机号空串与空数组视为相同', () => {
    const items = diffGraphs(graph([member({ phones: [''] })]), graph([member({ phones: [] })]))
    expect(items).toEqual([])
  })

  it('手机号顺序不同视为不同（顺序即展示顺序）', () => {
    const items = diffGraphs(
      graph([member({ phones: ['1', '2'] })]),
      graph([member({ phones: ['2', '1'] })]),
    )
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('member_update')
  })

  it('覆盖所有参与比较的成员字段', () => {
    expect(MEMBER_FIELDS).toContain('name')
    expect(MEMBER_FIELDS).toContain('phones')
    expect(MEMBER_FIELDS).not.toContain('id')
    expect(MEMBER_FIELDS).not.toContain('updatedAt')
  })
})

describe('diffGraphs · 关系', () => {
  it('新增关系产出一条 relation_add', () => {
    const items = diffGraphs(graph([member(), member({ id: 2, name: '李四' })]), graph(
      [member(), member({ id: 2, name: '李四' })],
      [relation()],
    ))
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('relation_add')
    expect(items[0].targetRelationId).toBe(100)
    expect(items[0].after.relationType).toBe('child')
  })

  it('改关系类型产出一条 relation_update', () => {
    const items = diffGraphs(
      graph([member(), member({ id: 2, name: '李四' })], [relation()]),
      graph([member(), member({ id: 2, name: '李四' })], [relation({ relationType: 'adopted_child' })]),
    )
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('relation_update')
    expect(items[0].before.relationType).toBe('child')
    expect(items[0].after.relationType).toBe('adopted_child')
  })

  it('删除关系产出一条 relation_delete', () => {
    const items = diffGraphs(
      graph([member(), member({ id: 2, name: '李四' })], [relation()]),
      graph([member(), member({ id: 2, name: '李四' })]),
    )
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('relation_delete')
    expect(items[0].before.relationType).toBe('child')
  })
})

describe('diffGraphs · 称谓别名', () => {
  it('新增别名产出一条 alias_update', () => {
    const items = diffGraphs(graph(), graph([], [], { father: '父亲' }))
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('alias_update')
    expect(items[0].before).toEqual({ code: 'father', value: null })
    expect(items[0].after).toEqual({ code: 'father', value: '父亲' })
  })

  it('移除别名时 after.value 为 null', () => {
    const items = diffGraphs(graph([], [], { father: '父亲' }), graph())
    expect(items).toHaveLength(1)
    expect(items[0].after.value).toBeNull()
  })

  it('别名未变不产出条目', () => {
    expect(diffGraphs(graph([], [], { father: '父亲' }), graph([], [], { father: '父亲' }))).toEqual([])
  })
})

describe('diffGraphs · 顺序保证依赖可应用', () => {
  it('新增成员排在新增关系之前', () => {
    const base = graph([member()])
    const working = graph(
      [member(), member({ id: 2, name: '李四' })],
      [relation({ memberId: 1, relatedId: 2 })],
    )
    const kinds = diffGraphs(base, working).map(it => it.kind)
    expect(kinds.indexOf('member_add')).toBeLessThan(kinds.indexOf('relation_add'))
  })

  it('删除关系排在删除成员之前', () => {
    const base = graph([member(), member({ id: 2, name: '李四' })], [relation()])
    const working = graph([member()])
    const kinds = diffGraphs(base, working).map(it => it.kind)
    expect(kinds.indexOf('relation_delete')).toBeLessThan(kinds.indexOf('member_delete'))
  })
})
