import { describe, expect, it } from 'vitest'
import { MarriagePolicy, RelationType } from '../../src/config/relationTypes.js'
import { activeMarriagesOf, checkActiveMarriageAllowed, isMonogamy } from '../../src/domain/marriageRules.js'
import { marriageKindLabel, marriageKindOptions } from '../../src/domain/unionAttrs.js'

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

  it('名分文案按配偶性别区分，伴侣固定为「伴侣」', () => {
    const spouse = { relationType: RelationType.SPOUSE, attrs: { kind: 'principal' } }
    expect(marriageKindLabel(spouse, 'female')).toBe('正室')
    expect(marriageKindLabel(spouse, 'male')).toBe('原配')
    expect(marriageKindLabel({ relationType: RelationType.PARTNER, attrs: {} }, 'female')).toBe('伴侣')
    expect(marriageKindLabel({ relationType: RelationType.SPOUSE, attrs: {} }, 'female')).toBe('')
    const opts = marriageKindOptions('female')
    expect(opts.map(o => o.value)).toContain('concubine')
    expect(opts.find(o => o.value === 'successor').label).toBe('继室')
  })
})
