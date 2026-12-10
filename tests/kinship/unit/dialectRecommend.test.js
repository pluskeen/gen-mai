import { describe, expect, it } from 'vitest'
import { getDialectRecommendations } from '../../../src/utils/kinship/dialectRecommend.js'

describe('getDialectRecommendations', () => {
  it('returns empty when code empty', () => {
    expect(getDialectRecommendations('')).toEqual([])
  })

  it('suggests 粤语 when different from standard', () => {
    const recs = getDialectRecommendations('f', { standardTitles: ['爸爸', '父亲'] })
    const gd = recs.find((r) => r.id === 'guangdong')
    expect(gd?.titles).toContain('老窦')
  })

  it('omits dialect titles identical to standard', () => {
    const recs = getDialectRecommendations('f', { standardTitles: ['老窦'] })
    const gd = recs.find((r) => r.id === 'guangdong')
    expect(gd).toBeUndefined()
  })

  it('suggests 北方 for maternal grandmother when different', () => {
    const recs = getDialectRecommendations('m,m', { standardTitles: ['外婆', '外祖母'] })
    const north = recs.find((r) => r.id === 'north')
    expect(north?.titles).toContain('姥姥')
  })
})
