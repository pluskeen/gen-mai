import { describe, expect, it } from 'vitest'
import {
  buildMemberMap,
  countsText,
  describeItem,
  isDeleteItem,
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

describe('summarizeItems', () => {
  it('一次给出数量、单行文案与逐条明细', () => {
    const result = summarizeItems(
      [
        { id: 'i1', kind: 'member_add', after: { name: '张三' }, status: 'pending' },
        { id: 'i2', kind: 'member_delete', before: { name: '李四' }, status: 'conflict' },
      ],
      { memberMap },
    )
    expect(result.text).toBe('新增 1 人 · 删除 1 人')
    expect(result.lines).toEqual([
      { id: 'i1', kind: 'member_add', tone: 'add', text: '新增成员【张三】', status: 'pending' },
      { id: 'i2', kind: 'member_delete', tone: 'danger', text: '删除成员【李四】', status: 'conflict' },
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
