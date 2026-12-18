import { describe, expect, it } from 'vitest'
import {
  canMergeSubmission,
  formatSubmissionTime,
  isOpenSubmission,
  reviewProgressLabel,
  sortSubmissionsAsc,
  splitReviewProgress,
  unresolvedOpenSubmissionIds,
} from '../../src/services/changeReviewOrder.js'

const open = (id, createdAt) => ({
  id,
  createdAt,
  items: [{ id: `${id}-i`, status: 'pending' }],
})

const closed = (id, createdAt) => ({
  id,
  createdAt,
  items: [{ id: `${id}-i`, status: 'accepted' }],
})

describe('changeReviewOrder', () => {
  it('组内按提交时间正序', () => {
    const sorted = sortSubmissionsAsc([
      open('b', '2026-12-16T12:00:00Z'),
      open('a', '2026-12-16T10:00:00Z'),
      open('c', '2026-12-16T11:00:00Z'),
    ])
    expect(sorted.map(s => s.id)).toEqual(['a', 'c', 'b'])
  })

  it('仅最早一笔仍开放的提交可合并', () => {
    const list = [
      closed('s0', '2026-12-16T09:00:00Z'),
      open('s1', '2026-12-16T10:00:00Z'),
      open('s2', '2026-12-16T11:00:00Z'),
    ]
    expect(canMergeSubmission(list, 's1')).toBe(true)
    expect(canMergeSubmission(list, 's2')).toBe(false)
    expect(canMergeSubmission(list, 's0')).toBe(false)
  })

  it('全部已结案则不可合并', () => {
    const list = [closed('s1', '2026-12-16T10:00:00Z')]
    expect(isOpenSubmission(list[0])).toBe(false)
    expect(canMergeSubmission(list, 's1')).toBe(false)
  })

  it('格式化绝对提交时间', () => {
    expect(formatSubmissionTime('2026-12-16T03:08:00+00:00')).toMatch(/2026-12-16 \d{2}:\d{2}/)
    expect(formatSubmissionTime('')).toBe('')
  })

  it('未纳入待发布清单的开放包视为仍待处理', () => {
    const groups = [{
      submissions: [
        open('s1', '2026-12-16T10:00:00Z'),
        open('s2', '2026-12-16T11:00:00Z'),
        closed('s3', '2026-12-16T12:00:00Z'),
      ],
    }]
    expect(unresolvedOpenSubmissionIds(groups, [{ submissionId: 's1' }])).toEqual(['s2'])
    expect(unresolvedOpenSubmissionIds(groups, [
      { submissionId: 's1' },
      { submissionId: 's2' },
    ])).toEqual([])
  })

  it('无 items 时用 counts 判定开放', () => {
    expect(isOpenSubmission({ id: 'x', counts: { pending: 1, conflict: 0 }, items: [] })).toBe(true)
    expect(isOpenSubmission({ id: 'y', counts: { pending: 0, conflict: 0 }, items: [] })).toBe(false)
  })

  it('已合并条数要从队列里减掉，避免与待合并重复计数', () => {
    // 写入 1 条、队列共 3 条 → 已合并 1、待合并 2
    expect(splitReviewProgress({ pendingTotal: 3, merged: 1 })).toEqual({ merged: 1, remaining: 2 })
    // 全部写入 → 待合并 0
    expect(splitReviewProgress({ pendingTotal: 3, merged: 3 })).toEqual({ merged: 3, remaining: 0 })
    // merged 超过队列（理论上不该发生）时不出现负数
    expect(splitReviewProgress({ pendingTotal: 1, merged: 2 })).toEqual({ merged: 2, remaining: 0 })
    expect(splitReviewProgress()).toEqual({ merged: 0, remaining: 0 })
  })

  it('部分写入显示已合并 / 待合并，全部写入显示待发布', () => {
    expect(reviewProgressLabel({ merged: 1, remaining: 2 })).toBe('1 条已合并，2 条待合并')
    expect(reviewProgressLabel({ merged: 3, remaining: 0 })).toBe('3 条已合并，待发布')
  })
})
