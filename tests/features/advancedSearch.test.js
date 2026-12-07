import { describe, expect, it } from 'vitest'
import { RelationType } from '../../src/config/relationTypes'
import { RelationFilter, runAdvancedMemberSearch } from '../../src/utils/advancedSearch'

const m = (id, name, gender, birthDate = '') => ({
  id,
  name,
  gender,
  birthDate,
})

const rel = (id, memberId, relatedId, relationType, attrs) => ({
  id,
  memberId,
  relatedId,
  relationType,
  ...(attrs ? { attrs } : {}),
})

describe('advancedSearch', () => {
  const members = [
    m('me', '张三', 'male', '1990-01-01'),
    m('f', '张父', 'male', '1966-01-01'),
    m('s', '张小宝', 'male', '2018-06-01'),
    m('w', '李四', 'female', ''),
  ]

  const relationships = [
    rel('r1', 'f', 'me', RelationType.CHILD),
    rel('r2', 'me', 's', RelationType.CHILD),
    rel('r3', 'me', 'w', RelationType.SPOUSE),
  ]

  it('姓名前缀匹配', () => {
    const result = runAdvancedMemberSearch({
      members,
      relationships,
      criteria: {
        nameKeyword: '张',
        nameMode: 'prefix',
      },
    })
    expect(result.total).toBe(3)
  })

  it('AND 组合应同时满足多个条件', () => {
    const result = runAdvancedMemberSearch({
      members,
      relationships,
      criteria: {
        logic: 'and',
        nameKeyword: '张',
        nameMode: 'contains',
        birthYearStart: 1980,
        birthYearEnd: 2000,
      },
    })
    expect(result.results.map(r => r.id)).toEqual(['me'])
  })

  it('关系筛选按亲子边方向区分「有父母」与「有子女」', () => {
    const ids = (relationTypes) =>
      runAdvancedMemberSearch({ members, relationships, criteria: { relationTypes } }).results.map(r => r.id).sort()

    expect(ids([RelationFilter.PARENT])).toEqual(['me', 's'])
    expect(ids([RelationFilter.CHILD])).toEqual(['f', 'me'])
    expect(ids([RelationType.SPOUSE])).toEqual(['me', 'w'])
  })

  it('辈分范围基于基准人推导', () => {
    const result = runAdvancedMemberSearch({
      members,
      relationships,
      baseMemberId: 'me',
      criteria: {
        generationMin: 1,
        generationMax: 1,
      },
    })
    expect(result.results.map(r => r.id)).toEqual(['f'])
  })

  it('未选择基准人时辈分和距离排序降级并给出提示', () => {
    const result = runAdvancedMemberSearch({
      members,
      relationships,
      criteria: {
        generationMin: -1,
        generationMax: 1,
        sortBy: 'distance',
      },
    })

    expect(result.warnings.length).toBeGreaterThan(0)
    expect(result.total).toBe(4)
  })

  describe('婚姻名分 / 出身筛选', () => {
    const ms = [
      m('f', '张父', 'male', '1950-01-01'),
      m('w1', '王氏', 'female', ''),
      m('w2', '李氏', 'female', ''),
      m('p', '赵姑', 'female', ''),
      m('c1', '嫡子', 'male', '1975-01-01'),
      m('c2', '庶子', 'male', '1978-01-01'),
      m('c3', '私生子', 'male', '1980-01-01'),
    ]
    const withAttrs = (id, memberId, relatedId, relationType, attrs) => ({ id, memberId, relatedId, relationType, attrs })
    const rels = [
      withAttrs('u1', 'f', 'w1', RelationType.SPOUSE, { kind: 'principal' }),
      withAttrs('u2', 'f', 'w2', RelationType.SPOUSE, { kind: 'concubine' }),
      withAttrs('u3', 'f', 'p', RelationType.PARTNER, {}),
      withAttrs('e1', 'f', 'c1', RelationType.CHILD, { otherParentId: 'w1' }),
      withAttrs('e2', 'f', 'c2', RelationType.CHILD, { otherParentId: 'w2' }),
      withAttrs('e3', 'f', 'c3', RelationType.CHILD, { otherParentId: 'p' }),
    ]
    const names = (criteria) =>
      runAdvancedMemberSearch({ members: ms, relationships: rels, criteria }).results.map((r) => r.name).sort()

    it('按婚姻名分筛选：侧室', () => {
      expect(names({ unionKinds: ['concubine'] })).toEqual(['张父', '李氏'].sort())
    })

    it('按婚姻名分筛选：非婚伴侣', () => {
      expect(names({ unionKinds: ['partner'] })).toEqual(['张父', '赵姑'].sort())
    })

    it('按出身筛选：庶出 / 非婚生 / 两者', () => {
      expect(names({ origins: ['concubine'] })).toEqual(['庶子'])
      expect(names({ origins: ['nonmarital'] })).toEqual(['私生子'])
      expect(names({ origins: ['concubine', 'nonmarital'] })).toEqual(['庶子', '私生子'].sort())
    })

    it('名分与出身可与其他条件组合（且）', () => {
      expect(names({ origins: ['concubine'], nameKeyword: '庶', logic: 'and' })).toEqual(['庶子'])
      expect(names({ origins: ['concubine'], nameKeyword: '嫡', logic: 'and' })).toEqual([])
    })

    it('旧的已保存检索条件（无这两个字段）仍可运行', () => {
      expect(names({ nameKeyword: '张' })).toEqual(['张父'])
    })
  })
})
