import { describe, expect, it } from 'vitest'
import {
  buildMemberMap,
  buildRelationMap,
  canExpandItem,
  countsText,
  describeItem,
  isDeleteItem,
  itemDetailRows,
  itemTone,
  summarizeCounts,
  summarizeItems,
} from '../../src/services/changeSummary.js'

const memberMap = buildMemberMap([
  { id: 1, name: '张三', gender: 'male' },
  { id: 2, name: '李四', gender: 'female' },
])

describe('itemTone · 色彩语义', () => {
  it('新增为绿（add），删除为红（danger），修改为主色（update）', () => {
    expect(itemTone('member_add')).toBe('add')
    expect(itemTone('relation_add')).toBe('add')
    expect(itemTone('member_delete')).toBe('danger')
    expect(itemTone('relation_delete')).toBe('danger')
    expect(itemTone('member_update')).toBe('update')
    expect(itemTone('alias_update')).toBe('update')
  })

  it('只有两类删除算危险操作', () => {
    expect(isDeleteItem({ kind: 'member_delete' })).toBe(true)
    expect(isDeleteItem({ kind: 'relation_delete' })).toBe(true)
    expect(isDeleteItem({ kind: 'member_update' })).toBe(false)
  })
})

describe('describeItem · 成员', () => {
  it('新增成员', () => {
    expect(
      describeItem({ kind: 'member_add', after: { name: '张三' } }, memberMap),
    ).toBe('新增成员【张三】')
  })

  it('新增成员无名字时给占位', () => {
    expect(describeItem({ kind: 'member_add', after: {} }, memberMap)).toBe('新增成员【未命名】')
  })

  it('修改成员列出变更字段的中文名', () => {
    expect(
      describeItem(
        { kind: 'member_update', targetMemberId: 1, after: { name: '张三丰', notes: '改' } },
        memberMap,
      ),
    ).toBe('修改成员【张三】：姓名、备注')
  })

  it('targetMemberId 为字符串时仍能解析名字（避免显示 #id）', () => {
    const map = buildMemberMap([{ id: 1797474446302534, name: '龙露琳' }])
    expect(
      describeItem(
        { kind: 'member_update', targetMemberId: '1797474446302534', after: { avatar: 'x' } },
        map,
      ),
    ).toBe('修改成员【龙露琳】：头像')
  })

  it('删除成员用 before 里的名字（成员已不存在）', () => {
    expect(
      describeItem({ kind: 'member_delete', targetMemberId: 999, before: { name: '王五' } }, memberMap),
    ).toBe('删除成员【王五】')
  })

  it('成员不存在且没有 before.name 时退回 #id', () => {
    expect(describeItem({ kind: 'member_delete', targetMemberId: 999, before: {} }, memberMap))
      .toBe('删除成员【#999】')
  })
})

describe('describeItem · 关系', () => {
  it('新增关系拼出「谁是谁的谁」', () => {
    expect(
      describeItem(
        {
          kind: 'relation_add',
          after: { memberId: 1, relatedId: 2, relationType: 'child' },
        },
        memberMap,
      ),
    ).toBe('新增关系：【李四】是【张三】的【女儿】')
  })

  it('修改关系类型时展示前后类型', () => {
    expect(
      describeItem(
        {
          kind: 'relation_update',
          after: { memberId: 1, relatedId: 2, relationType: 'adopted_child' },
          before: { relationType: 'child' },
        },
        memberMap,
      ),
    ).toContain('子女 → 养子女')
  })

  it('relation_update 差集不含两端时，从本机关系补姓名', () => {
    const relationMap = buildRelationMap([
      { id: 100, memberId: 1, relatedId: 2, relationType: 'spouse' },
    ])
    const text = describeItem(
      {
        kind: 'relation_update',
        targetRelationId: 100,
        before: { relationType: 'spouse', attrs: {} },
        after: { relationType: 'divorced', attrs: { divorceDate: '2026-12-17' } },
      },
      memberMap,
      relationMap,
    )
    expect(text).toBe('修改关系：【李四】是【张三】的【前配偶】（配偶 → 前配偶）')
    expect(text).not.toContain('undefined')
  })

  it('relation_update 找不到关系时不拼 #undefined', () => {
    const text = describeItem(
      {
        kind: 'relation_update',
        targetRelationId: 100,
        before: { relationType: 'spouse' },
        after: { relationType: 'divorced' },
      },
      memberMap,
    )
    expect(text).toBe('修改关系（配偶 → 前配偶）')
    expect(text).not.toContain('undefined')
  })

  it('删除关系用 before 拼句', () => {
    expect(
      describeItem(
        { kind: 'relation_delete', before: { memberId: 2, relatedId: 1, relationType: 'spouse' } },
        memberMap,
      ),
    ).toContain('删除关系：')
  })
})

describe('describeItem · 别名', () => {
  it('设置别名', () => {
    expect(
      describeItem({ kind: 'alias_update', before: { code: 'father', value: null }, after: { code: 'father', value: '父亲' } }),
    ).toBe('设置称谓别名：father → 父亲')
  })

  it('移除别名', () => {
    expect(
      describeItem({ kind: 'alias_update', before: { code: 'father', value: '父亲' }, after: { code: 'father', value: null } }),
    ).toBe('移除称谓别名（father）')
  })
})

describe('summarizeCounts / countsText', () => {
  it('按类型计数', () => {
    const counts = summarizeCounts([
      { kind: 'member_add' },
      { kind: 'member_add' },
      { kind: 'member_update' },
      { kind: 'member_delete' },
      { kind: 'relation_add' },
      { kind: 'relation_delete' },
      { kind: 'alias_update' },
    ])
    expect(counts).toEqual({ add: 2, update: 1, delete: 1, relation: 3, total: 7 })
  })

  it('只列非零项', () => {
    expect(countsText({ add: 3, update: 0, delete: 1, relation: 0 })).toBe('新增 3 人 · 删除 1 人')
  })

  it('全零给空串', () => {
    expect(countsText({ add: 0, update: 0, delete: 0, relation: 0 })).toBe('')
  })
})

describe('canExpandItem / itemDetailRows', () => {
  it('仅新增/修改成员可展开', () => {
    expect(canExpandItem({ kind: 'member_add' })).toBe(true)
    expect(canExpandItem({ kind: 'member_update' })).toBe(true)
    expect(canExpandItem({ kind: 'member_delete' })).toBe(false)
    expect(canExpandItem({ kind: 'relation_add' })).toBe(false)
    expect(canExpandItem({ kind: 'relation_delete' })).toBe(false)
    expect(canExpandItem({ kind: 'relation_update' })).toBe(false)
  })

  it('修改成员只列出有变化的字段，头像不甩原始串', () => {
    const rows = itemDetailRows({
      kind: 'member_update',
      before: { avatar: '', birthDateLunar: '一九九〇年正月初一', notes: '旧' },
      after:  { avatar: 'data:image/png;base64,xxx', birthDateLunar: '一九九〇年正月初二', notes: '旧' },
    })
    expect(rows.map(r => r.field).sort()).toEqual(['avatar', 'birthDateLunar'])
    expect(rows.find(r => r.field === 'avatar')).toMatchObject({
      before: '（空）',
      after: '已设置',
    })
  })

  it('新增成员跳过仍为空的字段', () => {
    const rows = itemDetailRows({
      kind: 'member_add',
      before: {},
      after: { name: '赵云', gender: 'male', notes: '', phones: [], attrs: {} },
    })
    expect(rows.map(r => r.field).sort()).toEqual(['gender', 'name'])
    expect(rows.find(r => r.field === 'gender').after).toBe('男')
  })

  it('明细顺序让公历/农历生日相邻', () => {
    const rows = itemDetailRows({
      kind: 'member_add',
      before: {},
      after: {
        name: '甲',
        birthDateLunar: '正月初一',
        gender: 'male',
        birthDate: '1990-01-01',
      },
    })
    expect(rows.map(r => r.field)).toEqual(['name', 'gender', 'birthDate', 'birthDateLunar'])
  })

  it('不可展开的 kind 返回空明细', () => {
    expect(itemDetailRows({
      kind: 'relation_add',
      after: { memberId: 1, relatedId: 2, relationType: 'child' },
    })).toEqual([])
  })
})

describe('summarizeItems', () => {
  it('一次给出数量、单行文案与逐条明细', () => {
    const result = summarizeItems(
      [
        { id: 'i1', kind: 'member_add', after: { name: '张三' } },
        { id: 'i2', kind: 'member_delete', before: { name: '李四' } },
      ],
      { memberMap },
    )
    expect(result.text).toBe('新增 1 人 · 删除 1 人')
    expect(result.lines).toEqual([
      { id: 'i1', kind: 'member_add', tone: 'add', text: '新增成员【张三】' },
      { id: 'i2', kind: 'member_delete', tone: 'danger', text: '删除成员【李四】' },
    ])
  })

  it('可从 members 数组自动建表', () => {
    const result = summarizeItems(
      [{ id: 'i1', kind: 'member_update', targetMemberId: 1, after: { name: '甲' } }],
      { members: [{ id: 1, name: '张三' }] },
    )
    expect(result.lines[0].text).toContain('张三')
  })
})
