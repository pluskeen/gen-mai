import { describe, expect, it } from 'vitest'
import {
  SUBMIT_GUARDS,
  describeGuards,
  runSubmitGuards,
} from '../../src/services/changeSubmitGuards'

/**
 * 提交前校验插槽。
 *
 * 当前登记表为空（默认不拦任何东西），所以这里的测试主要锁「插槽契约」：
 *   返回值归一化、severity 语义、guard 抛异常不阻塞提交。
 * 以后往 SUBMIT_GUARDS 加真规则时，也应该各自补用例。
 */

const CONTEXT = {
  treeId:   'tree-1',
  items:    [{ kind: 'member_add', targetMemberId: 3 }],
  base:     { cloudUpdatedAt: '2026-01-01T00:00:00.000000+00:00', members: [], relationships: [] },
  graph:    { members: [], relationships: [], titleAliases: {} },
  validate: () => ({ errors: [], warnings: [] }),
}

describe('runSubmitGuards · 默认不拦', () => {
  it('登记表为空 → 无 error 无 warning', () => {
    const result = runSubmitGuards(CONTEXT)
    expect(result).toEqual({ errors: [], warnings: [], issues: [] })
  })

  it('默认登记表确实为空（接缝改造不改变现有行为）', () => {
    expect(SUBMIT_GUARDS).toEqual([])
  })
})

describe('runSubmitGuards · 返回值归一化', () => {
  it('返回 null / undefined / [] 都视为通过', () => {
    expect(runSubmitGuards(CONTEXT, [() => null]).errors).toEqual([])
    expect(runSubmitGuards(CONTEXT, [() => undefined]).errors).toEqual([])
    expect(runSubmitGuards(CONTEXT, [() => []]).errors).toEqual([])
  })

  it('返回单个 issue 对象也能识别', () => {
    const result = runSubmitGuards(CONTEXT, [() => ({ message: '日期不合法' })])
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0].message).toBe('日期不合法')
  })

  it('severity 缺省视为 error', () => {
    const result = runSubmitGuards(CONTEXT, [() => ({ message: 'x' })])
    expect(result.errors[0].severity).toBe('error')
  })

  it('severity=warning 不进 errors', () => {
    const result = runSubmitGuards(CONTEXT, [
      () => ({ message: '建议补全生日', severity: 'warning' }),
    ])
    expect(result.errors).toHaveLength(0)
    expect(result.warnings).toHaveLength(1)
  })
})

describe('runSubmitGuards · 多个 guard 合并', () => {
  it('按顺序合并所有 guard 的 issue', () => {
    const result = runSubmitGuards(CONTEXT, [
      () => ({ message: 'A' }),
      () => [{ message: 'B', severity: 'warning' }],
      () => null,
      () => ({ message: 'C' }),
    ])
    expect(result.errors.map(it => it.message)).toEqual(['A', 'C'])
    expect(result.warnings.map(it => it.message)).toEqual(['B'])
    expect(result.issues).toHaveLength(3)
  })
})

describe('runSubmitGuards · guard 自身出错', () => {
  /**
   * 校验器自己的 bug 不该把用户卡死在「无法提交」上，
   * 但也不能静默失败 —— 降级为 warning 暴露出来。
   */
  it('抛异常 → 降级为 warning，不产生 error', () => {
    const result = runSubmitGuards(CONTEXT, [
      () => {
        throw new Error('boom')
      },
    ])
    expect(result.errors).toHaveLength(0)
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0].code).toBe('GUARD_THREW')
    expect(result.warnings[0].message).toContain('boom')
  })

  it('一个 guard 抛异常不影响其他 guard', () => {
    const result = runSubmitGuards(CONTEXT, [
      () => {
        throw new Error('boom')
      },
      () => ({ message: '真的有问题' }),
    ])
    expect(result.errors.map(it => it.message)).toEqual(['真的有问题'])
  })
})

describe('describeGuards', () => {
  it('取第一条 error 的文案', () => {
    expect(describeGuards({ errors: [{ message: '第一条' }, { message: '第二条' }] })).toBe('第一条')
  })

  it('没有 error → 空串', () => {
    expect(describeGuards({ errors: [] })).toBe('')
    expect(describeGuards({})).toBe('')
  })
})
