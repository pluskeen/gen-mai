import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * CalendarDateField 没有 DOM 测试环境。打开弹框是否回填农历，
 * 直接核对源码：modelValue watcher 只能同步选择器，不能 emit 农历原文。
 */
const source = readFileSync(
  new URL('../../src/components/forms/CalendarDateField.vue', import.meta.url),
  'utf8',
)

describe('CalendarDateField · 打开弹框不回填农历', () => {
  it('modelValue watcher 只同步农历选择器，不写入 lunarText', () => {
    const start = source.indexOf('() => props.modelValue')
    expect(start).toBeGreaterThan(-1)
    const block = source.slice(start, source.indexOf('{ immediate: true }', start))
    expect(block).toContain('syncLunarFromSolar')
    expect(block).not.toContain('emitLunarText')
  })

  it('用户改公历或农历时仍写入对应农历原文', () => {
    expect(source).toMatch(/function onSolarPick[\s\S]*emitLunarText/)
    expect(source).toMatch(/function commitLunar[\s\S]*emitLunarText/)
  })
})
