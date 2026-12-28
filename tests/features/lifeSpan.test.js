import { describe, expect, it } from 'vitest'
import { formatLifeSpanYears } from '../../src/utils/lunarDate.js'

describe('formatLifeSpanYears', () => {
  it('公历生卒都有时输出年份区间', () => {
    expect(formatLifeSpanYears({ birthDate: '1932-05-01', deathDate: '2008-11-02' })).toBe('1932–2008')
  })

  it('只有出生公历或只有农历原文时保留原文', () => {
    expect(formatLifeSpanYears({ birthDate: '1932-05-01' })).toBe('生 1932')
    expect(formatLifeSpanYears({ birthDateLunar: '农历丁巳年腊月十六' })).toBe('生 丁巳年腊月十六')
  })

  it('无卒年但标记已故时输出卒，有农历卒日时保留原文', () => {
    expect(formatLifeSpanYears({ birthDate: '1932-05-01', isDeceased: true })).toBe('1932–卒')
    expect(formatLifeSpanYears({ isDeceased: true })).toBe('卒')
    expect(formatLifeSpanYears({ birthDate: '1932-05-01', deathDateLunar: '癸未年三月初二' })).toBe('1932–癸未年三月初二')
  })

  it('无任何生卒信息时返回空串', () => {
    expect(formatLifeSpanYears({})).toBe('')
    expect(formatLifeSpanYears(null)).toBe('')
  })
})
