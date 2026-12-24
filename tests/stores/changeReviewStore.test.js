import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useChangeReviewStore } from '../../src/stores/changeReviewStore.js'
import {
  addAcceptedSubmissions,
  addRejectedSubmissions,
  getAcceptedSubmissions,
  getRejectedSubmissions,
} from '../../src/services/localReviewDecisions.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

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

/**
 * 「整树被覆盖 → 本机两份清单作废 → 通知抽屉重读」必须是同一个动作。
 * 拆成两步调用就会有人只清盘、忘了广播，抽屉拿过期 id 去同步，
 * 把「内容已被冲掉」的包标成 accepted（破坏 accepted ⟺ 内容已在正式版里）。
 */
describe('changeReviewStore · dropLocalDecisions', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('清空两份本机清单并让 localDecisionsSeq 前进', () => {
    const store = useChangeReviewStore()
    addAcceptedSubmissions('t1', ['s1'])
    addRejectedSubmissions('t1', [{ id: 's2', note: '不合' }])
    const before = store.localDecisionsSeq

    store.dropLocalDecisions('t1')

    expect(getAcceptedSubmissions('t1')).toEqual([])
    expect(getRejectedSubmissions('t1')).toEqual([])
    expect(store.localDecisionsSeq).toBe(before + 1)
  })

  it('无 treeId 时不动任何状态（不广播空事件）', () => {
    const store = useChangeReviewStore()
    const before = store.localDecisionsSeq
    store.dropLocalDecisions(null)
    expect(store.localDecisionsSeq).toBe(before)
  })
})
