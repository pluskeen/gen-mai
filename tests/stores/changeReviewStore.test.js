import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { GATE_TTL_MS, useChangeReviewStore } from '../../src/stores/changeReviewStore.js'

/**
 * 发布闸门 store（§1.1 A）。
 *
 * 权威判定在服务端 push_tree（GM425）；这里只是「前端已确认过」的缓存，
 * 用来避免发注定被拒的请求，以及驱动协作者只读等展示。
 * 因此：默认 unknown 不当作拦截，只有明确 blocked 且未过期才短路。
 */
describe('changeReviewStore · 协作闸门', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('未确认过时不是 blocked（交给服务端判定，避免离线永久卡死）', () => {
    const store = useChangeReviewStore()
    expect(store.gateFor('t1').state).toBe('unknown')
    expect(store.isGateBlocked('t1')).toBe(false)
  })

  it('确认有开放包后短路；换成别的树不再生效', () => {
    const store = useChangeReviewStore()
    store.markGateVerified('t1', { blocked: true, openCount: 2 })
    expect(store.isGateBlocked('t1')).toBe(true)
    expect(store.isGateBlocked('t2')).toBe(false)
  })

  it('结论有有效期：过期后不再据此短路', () => {
    const store = useChangeReviewStore()
    const staleAt = Date.now() - GATE_TTL_MS - 1
    store.markGateVerified('t1', { blocked: true, at: staleAt })
    expect(store.gateFor('t1').state).toBe('blocked')
    expect(store.isGateBlocked('t1')).toBe(false)
  })

  it('确认无开放包后不是 blocked', () => {
    const store = useChangeReviewStore()
    store.markGateVerified('t1', { blocked: false, openCount: 0 })
    expect(store.isGateBlocked('t1')).toBe(false)
  })

  it('查询失败回到 unknown，不残留上一轮的拦截结论', () => {
    const store = useChangeReviewStore()
    store.markGateVerified('t1', { blocked: true })
    store.markGateUnknown()
    expect(store.isGateBlocked('t1')).toBe(false)
  })

  it('协作者只读按树隔离，清空后失效', () => {
    const store = useChangeReviewStore()
    store.setCollabGate('t1', { editorStale: true })
    expect(store.isEditorCanvasReadonly('t1')).toBe(true)
    expect(store.isEditorCanvasReadonly('t2')).toBe(false)
    store.clearCollabGate()
    expect(store.isEditorCanvasReadonly('t1')).toBe(false)
  })
})

describe('changeReviewStore · 未发布清单', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('按树归属；clear 后两处都空', () => {
    const store = useChangeReviewStore()
    store.appendPendingResolution('t1', { submissionId: 's1', itemIds: ['i1'] }, { members: [] })
    expect(store.hasUnpublishedFor('t1')).toBe(true)
    expect(store.hasUnpublishedFor('t2')).toBe(false)
    expect(store.unpublishedCountFor('t1')).toBe(1)
    expect(store.rollbackSnapshot).toEqual({ members: [] })

    store.clearUnpublished()
    expect(store.hasUnpublishedFor('t1')).toBe(false)
    expect(store.pendingResolutions).toEqual([])
    expect(store.rollbackSnapshot).toBe(null)
  })

  it('同树追加共用首次快照；换树写入会清掉旧清单', () => {
    const store = useChangeReviewStore()
    const snap1 = { members: [1] }
    const snap2 = { members: [2] }
    store.appendPendingResolution('t1', { submissionId: 's1', itemIds: ['i1'] }, snap1)
    store.appendPendingResolution('t1', { submissionId: 's2', itemIds: ['i2'] }, snap2)
    expect(store.pendingResolutions).toHaveLength(2)
    expect(store.rollbackSnapshot).toEqual(snap1)

    store.appendPendingResolution('t2', { submissionId: 's3', itemIds: ['i3'] }, snap2)
    expect(store.unpublishedTreeId).toBe('t2')
    expect(store.pendingResolutions).toEqual([{ submissionId: 's3', itemIds: ['i3'] }])
    expect(store.rollbackSnapshot).toEqual(snap2)
  })

  it('markPublished 后进入待记账；retain 只留失败包', () => {
    const store = useChangeReviewStore()
    store.appendPendingResolution('t1', { submissionId: 's1', itemIds: ['i1'] }, { members: [] })
    store.appendPendingResolution('t1', { submissionId: 's2', itemIds: ['i2'] })
    store.markPublished('t1', '2026-12-15T07:00:00Z')

    expect(store.publishedAtFor('t1')).toBe('2026-12-15T07:00:00Z')
    expect(store.needsRecordFor('t1')).toBe(true)
    expect(store.rollbackSnapshot).toBe(null)

    store.retainPendingResolutions('t1', [{ submissionId: 's2', itemIds: ['i2'] }])
    expect(store.pendingResolutions).toEqual([{ submissionId: 's2', itemIds: ['i2'] }])
    expect(store.needsRecordFor('t1')).toBe(true)

    store.retainPendingResolutions('t1', [])
    expect(store.hasUnpublishedFor('t1')).toBe(false)
    expect(store.publishedAtFor('t1')).toBe(null)
  })
})
