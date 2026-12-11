import { describe, expect, it } from 'vitest'
import { buildFixSummary, fixTextOf } from '../../../src/utils/kinship/uiResult.js'

describe('fixTextOf', () => {
  it('空标记返回空串，便于调用方 filter 掉', () => {
    expect(fixTextOf('')).toBe('')
    expect(fixTextOf(null)).toBe('')
    expect(fixTextOf(undefined)).toBe('')
  })

  it('映射表里的标记转人读文本', () => {
    expect(fixTextOf('ext-atom-fold')).toBe('扩展原子折价查词')
    expect(fixTextOf('age-disambiguated-vs-spouse')).toBe('按配偶生日收窄长幼')
  })

  it('带参数的标记保留参数内容', () => {
    expect(fixTextOf('multi-result-retained:目标人生日未填写')).toBe(
      '保留多候选（目标人生日未填写）',
    )
    expect(fixTextOf('age-disambiguated-depth-2-generation')).toBe('按第2代参照人生日收窄长幼')
  })

  it('未知标记原样返回，不吞掉信息', () => {
    expect(fixTextOf('some-unknown-fix')).toBe('some-unknown-fix')
  })
})

describe('buildFixSummary', () => {
  it('无修正给「无」，多项用顿号拼接', () => {
    expect(buildFixSummary([])).toBe('无')
    expect(buildFixSummary(null)).toBe('无')
    expect(buildFixSummary(['ext-atom-fold', 'age-disambiguated-vs-ref'])).toBe(
      '扩展原子折价查词、按同辈参照人生日收窄长幼',
    )
  })
})
