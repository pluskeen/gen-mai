import { describe, expect, it } from 'vitest'
import {
  canMergeSubmission,
  formatSubmissionTime,
  isOpenSubmission,
  sortSubmissionsAsc,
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
})
