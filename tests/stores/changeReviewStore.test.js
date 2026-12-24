import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useChangeReviewStore } from '../../src/stores/changeReviewStore.js'

describe('changeReviewStore · 协作者只读标记', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('可设置 / 清空', () => {
    const store = useChangeReviewStore()
    store.setEditorStale(true)
    expect(store.isEditorCanvasReadonly('t1')).toBe(true)
    store.clearCollabGate()
    expect(store.isEditorCanvasReadonly('t1')).toBe(false)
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
