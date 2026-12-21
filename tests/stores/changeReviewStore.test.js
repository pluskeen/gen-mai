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

  it('reviewPublishBlocked 无 TTL：闸门缓存过期后仍保持拦截标记', () => {
    const store = useChangeReviewStore()
    const staleAt = Date.now() - GATE_TTL_MS - 1
    store.markGateVerified('t1', { blocked: true, at: staleAt })
    store.setCollabGate('t1', { reviewPublishBlocked: true })
    expect(store.isGateBlocked('t1')).toBe(false)
    expect(store.reviewPublishBlocked).toBe(true)
    expect(store.gateTreeId).toBe('t1')
  })
})

/**
 * 提交包预览（§8.3.1）：状态挂 store，因为画布与抽屉各在一处。
 * 同一时刻只允许一个包处于预览。
 */
describe('changeReviewStore · 预览态', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('未预览时 previewFor 为空', () => {
    const store = useChangeReviewStore()
    expect(store.previewFor('t1')).toBe(null)
    expect(store.isPreviewing('t1')).toBe(false)
  })

  it('按树隔离：别的树读不到这棵树的预览', () => {
    const store = useChangeReviewStore()
    store.setPreview('t1', 's1', { memberAdded: [1] }, { members: [] })
    expect(store.isPreviewing('t1')).toBe(true)
    expect(store.isPreviewing('t1', 's1')).toBe(true)
    expect(store.isPreviewing('t1', 's2')).toBe(false)
    expect(store.isPreviewing('t2')).toBe(false)
    expect(store.previewFor('t2')).toBe(null)
  })

  it('clearPreview 后整体清空（含快照）', () => {
    const store = useChangeReviewStore()
    store.setPreview('t1', 's1', { memberAdded: [1] }, { members: [] })
    store.clearPreview()
    expect(store.previewTreeId).toBe(null)
    expect(store.previewSubmissionId).toBe(null)
    expect(store.previewMarks).toBe(null)
    expect(store.previewSnapshot).toBe(null)
  })
})
