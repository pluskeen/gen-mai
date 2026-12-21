import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearLocalCloudDirty,
  isLocalCloudDirty,
  markLocalCloudDirty,
} from '../../src/services/cloudDirty.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

describe('cloudDirty · 未推送标记', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('未标记时不是 dirty', () => {
    expect(isLocalCloudDirty('t1')).toBe(false)
  })

  it('标记后可读取，清除后失效，且按树隔离', () => {
    markLocalCloudDirty('t1')
    expect(isLocalCloudDirty('t1')).toBe(true)
    expect(isLocalCloudDirty('t2')).toBe(false)
    clearLocalCloudDirty('t1')
    expect(isLocalCloudDirty('t1')).toBe(false)
  })
})
