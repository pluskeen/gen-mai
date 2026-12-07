import { describe, expect, it } from 'vitest'
import { MarriagePolicy, RelationType } from '../../src/config/relationTypes.js'
import { activeMarriagesOf, checkActiveMarriageAllowed, divorceDateIssue, isMonogamy, todayIso } from '../../src/domain/marriageRules.js'

const rels = [
  { id: 1, memberId: 'h', relatedId: 'w1', relationType: RelationType.SPOUSE },
  { id: 2, memberId: 'h', relatedId: 'w2', relationType: RelationType.DIVORCED },
  { id: 3, memberId: 'h', relatedId: 'p1', relationType: RelationType.PARTNER },
]

describe('marriageRules', () => {
  it('activeMarriagesOf 只统计存续婚姻，不含离婚与伴侣', () => {
    expect(activeMarriagesOf('h', rels).map(r => r.id)).toEqual([1])
    expect(activeMarriagesOf('h', rels, 1)).toEqual([])
    expect(activeMarriagesOf('p1', rels)).toEqual([])
  })

  it('一夫一妻：已有存续婚姻时不允许再增，排除自身后允许', () => {
    const blocked = checkActiveMarriageAllowed(MarriagePolicy.MONOGAMY, 'h', rels)
    expect(blocked.ok).toBe(false)
    expect(blocked.conflicts.map(r => r.id)).toEqual([1])
    expect(checkActiveMarriageAllowed(MarriagePolicy.MONOGAMY, 'h', rels, 1).ok).toBe(true)
    expect(checkActiveMarriageAllowed(MarriagePolicy.MONOGAMY, 'w2', rels).ok).toBe(true)
  })

  it('多段并存：始终允许', () => {
    expect(checkActiveMarriageAllowed(MarriagePolicy.PLURAL, 'h', rels).ok).toBe(true)
    expect(checkActiveMarriageAllowed(undefined, 'h', rels).ok).toBe(true)
  })

  it('isMonogamy 对非法值回落为多段并存', () => {
    expect(isMonogamy('monogamy')).toBe(true)
    expect(isMonogamy('plural')).toBe(false)
    expect(isMonogamy('xxx')).toBe(false)
    expect(isMonogamy(null)).toBe(false)
  })
})

describe('divorceDateIssue', () => {
  const a = { name: '甲', birthDate: '1950-01-01', deathDate: '2000-01-01' }
  const b = { name: '乙', birthDate: '1955-01-01', deathDate: null }
  const today = '2026-12-07'

  it('留空或合理区间内返回 null', () => {
    expect(divorceDateIssue('', [a, b], today)).toBeNull()
    expect(divorceDateIssue(undefined, [a, b], today)).toBeNull()
    expect(divorceDateIssue('1985-06-06', [a, b], today)).toBeNull()
  })

  it('早于任何一方出生日期', () => {
    expect(divorceDateIssue('1952-01-01', [a, b], today)).toContain('乙')
    expect(divorceDateIssue('1940-01-01', [a, b], today)).toContain('甲')
  })

  it('晚于任何一方去世日期', () => {
    expect(divorceDateIssue('2001-01-01', [a, b], today)).toContain('去世日期')
  })

  it('晚于今天', () => {
    expect(divorceDateIssue('2027-01-01', [b], today)).toContain('晚于今天')
  })

  it('一方缺少生卒日期时只校验已有的；成员缺失（null）不报错', () => {
    expect(divorceDateIssue('1900-01-01', [{ name: '丙' }, null], today)).toBeNull()
  })

  it('todayIso 输出 YYYY-MM-DD', () => {
    expect(todayIso(new Date(2026, 0, 5))).toBe('2026-01-05')
  })
})
