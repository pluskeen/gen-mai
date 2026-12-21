import { describe, expect, it } from 'vitest'
import {
  compareCloudTimestamps,
  isCloudUpdatedAtNewer,
} from '../../src/utils/cloudTimestamp.js'

describe('cloudTimestamp · 微秒精度', () => {
  const local = '2026-12-18T08:56:51.832100+00:00'
  const cloud = '2026-12-18T08:56:51.832945+00:00'

  it('Date 会把同一毫秒内的微秒差抹平', () => {
    expect(new Date(cloud) > new Date(local)).toBe(false)
    expect(new Date(cloud).getTime()).toBe(new Date(local).getTime())
  })

  it('同一毫秒内云端更新仍判定为更新', () => {
    expect(isCloudUpdatedAtNewer(cloud, local)).toBe(true)
    expect(compareCloudTimestamps(cloud, local)).toBe(1)
    expect(isCloudUpdatedAtNewer(local, cloud)).toBe(false)
  })

  it('字符串完全相同视为同一版本', () => {
    expect(isCloudUpdatedAtNewer(local, local)).toBe(false)
    expect(compareCloudTimestamps(local, local)).toBe(0)
  })

  it('毫秒位不同仍能分出先后', () => {
    expect(isCloudUpdatedAtNewer(
      '2026-12-18T08:56:51.833000+00:00',
      '2026-12-18T08:56:51.832945+00:00',
    )).toBe(true)
  })

  it('Z 与 +00:00 表示同一时刻', () => {
    expect(compareCloudTimestamps(
      '2026-01-01T00:00:00.000Z',
      '2026-01-01T00:00:00.000000+00:00',
    )).toBe(0)
    expect(isCloudUpdatedAtNewer(
      '2026-01-01T00:00:00.000001+00:00',
      '2026-01-01T00:00:00.000Z',
    )).toBe(true)
  })

  it('任一侧缺失时不当成云端更新', () => {
    expect(isCloudUpdatedAtNewer(cloud, null)).toBe(false)
    expect(isCloudUpdatedAtNewer(null, local)).toBe(false)
    expect(isCloudUpdatedAtNewer('', local)).toBe(false)
  })
})
