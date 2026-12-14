import { describe, expect, it } from 'vitest'
import { evaluateShrink, SHRINK_MIN_LOST, SHRINK_RATIO } from '../../src/services/syncGuard.js'

describe('evaluateShrink（同步前破坏性收缩判定）', () => {
  it('本地与云端一致时放行', () => {
    const v = evaluateShrink({ members: 39, relationships: 39 }, { members: 39, relationships: 39 })
    expect(v).toMatchObject({ block: false, reason: null, lostMembers: 0 })
  })

  it('本地比云端多（新增成员）时放行', () => {
    const v = evaluateShrink({ members: 10, relationships: 8 }, { members: 12, relationships: 9 })
    expect(v.block).toBe(false)
  })

  it('本地为空、云端非空 → 一律拦（清库场景）', () => {
    const v = evaluateShrink({ members: 3, relationships: 2 }, { members: 0, relationships: 0 })
    expect(v).toMatchObject({ block: true, reason: 'empty-local', lostMembers: 3 })
  })

  it('云端也为空时不拦（无可删）', () => {
    const v = evaluateShrink({ members: 0, relationships: 0 }, { members: 0, relationships: 0 })
    expect(v.block).toBe(false)
  })

  it('正常删掉一两个成员不拦（避免误伤日常操作）', () => {
    const v = evaluateShrink({ members: 39, relationships: 39 }, { members: 37, relationships: 36 })
    expect(v.block).toBe(false)
    expect(v.lostMembers).toBe(2)
  })

  it('丢失人数达到下限且超过比例 → 拦', () => {
    // 云端 20 人，本地 10 人：丢 10 ≥ 5 且 ≥ ceil(20*0.3)=6
    const v = evaluateShrink({ members: 20, relationships: 18 }, { members: 10, relationships: 4 })
    expect(v).toMatchObject({ block: true, reason: 'massive-loss', lostMembers: 10 })
  })

  it('39 人被覆盖成 1 人（实测事故）→ 拦', () => {
    const v = evaluateShrink({ members: 39, relationships: 39 }, { members: 1, relationships: 0 })
    expect(v).toMatchObject({ block: true, reason: 'massive-loss', lostMembers: 38, lostRelationships: 39 })
  })

  it('大库只丢少量成员时按比例放行', () => {
    // 云端 200 人，本地 194 人：丢 6 人，虽 ≥5 但 < ceil(200*0.3)=60
    const v = evaluateShrink({ members: 200, relationships: 190 }, { members: 194, relationships: 190 })
    expect(v.block).toBe(false)
  })

  it('阈值可注入，便于按业务调整', () => {
    const cloud = { members: 10, relationships: 10 }
    const local = { members: 8, relationships: 8 }
    expect(evaluateShrink(cloud, local, { minLost: 2, ratio: 0 }).block).toBe(true)
    expect(evaluateShrink(cloud, local, { minLost: 3, ratio: 0 }).block).toBe(false)
  })

  it('导出默认阈值常量', () => {
    expect(SHRINK_MIN_LOST).toBe(5)
    expect(SHRINK_RATIO).toBe(0.3)
  })

  it('关系减少但成员不减少时不拦（成员是主口径）', () => {
    const v = evaluateShrink({ members: 10, relationships: 20 }, { members: 10, relationships: 1 })
    expect(v.block).toBe(false)
    expect(v.lostRelationships).toBe(19)
  })

  it('入参缺字段不抛错，按 0 处理', () => {
    expect(() => evaluateShrink({}, {})).not.toThrow()
    expect(evaluateShrink(undefined, undefined).block).toBe(false)
  })
})
