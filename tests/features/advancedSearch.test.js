import { describe, expect, it } from 'vitest'
import { RelationType } from '../../src/config/relationTypes'
import { runAdvancedMemberSearch } from '../../src/utils/advancedSearch'

const m = (id, name, gender, birthDate = '') => ({
  id,
  name,
  gender,
  birthDate,
})

const rel = (id, memberId, relatedId, relationType) => ({
  id,
  memberId,
  relatedId,
  relationType,
})

describe('advancedSearch', () => {
  const members = [
    m('me', '张三', 'male', '1990-01-01'),
    m('f', '张父', 'male', '1966-01-01'),
    m('s', '张小宝', 'male', '2018-06-01'),
    m('w', '李四', 'female', ''),
  ]

  const relationships = [
    rel('r1', 'me', 'f', RelationType.FATHER),
    rel('r2', 'me', 's', RelationType.SON),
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

  it('关系类型筛选支持反向关系推导', () => {
    const result = runAdvancedMemberSearch({
      members,
      relationships,
      criteria: {
        relationTypes: [RelationType.FATHER],
      },
    })

    // me -> s 为 son，s 作为 relatedId 应可被反向识别为 father 角色
    expect(result.results.map(r => r.id)).toContain('s')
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
})
