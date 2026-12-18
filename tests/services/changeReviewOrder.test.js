import { describe, expect, it } from 'vitest'
import {
  canMergeSubmission,
  formatSubmissionTime,
  isOpenSubmission,
  isPublished,
  reviewProgress,
  reviewProgressLabel,
  sortSubmissionsAsc,
  unresolvedOpenSubmissionIds,
} from '../../src/services/changeReviewOrder.js'

/** 状态只存在提交上（§11），条目不再带 status */
const pending = (id, createdAt, total = 1) => ({ id, createdAt, status: 'pending', total })
const accepted = (id, createdAt, resolvedAt, total = 1) => ({
  id,
  createdAt,
  status: 'accepted',
  resolvedAt,
  total,
})
const rejected = (id, createdAt, resolvedAt) => ({
  id,
  createdAt,
  status: 'rejected',
  resolvedAt,
  total: 1,
})

describe('changeReviewOrder', () => {
  it('组内按提交时间正序', () => {
    const sorted = sortSubmissionsAsc([
      pending('b', '2026-12-16T12:00:00Z'),
      pending('a', '2026-12-16T10:00:00Z'),
      pending('c', '2026-12-16T11:00:00Z'),
    ])
    expect(sorted.map(s => s.id)).toEqual(['a', 'c', 'b'])
  })

  it('仅最早一笔仍 pending 的提交可合并', () => {
    const list = [
      rejected('s0', '2026-12-16T09:00:00Z', '2026-12-16T09:30:00Z'),
      pending('s1', '2026-12-16T10:00:00Z'),
      pending('s2', '2026-12-16T11:00:00Z'),
    ]
    expect(canMergeSubmission(list, 's1')).toBe(true)
    expect(canMergeSubmission(list, 's2')).toBe(false)
    expect(canMergeSubmission(list, 's0')).toBe(false)
  })

  it('全部已结案则不可合并', () => {
    const list = [accepted('s1', '2026-12-16T10:00:00Z', '2026-12-16T10:05:00Z')]
    expect(isOpenSubmission(list[0])).toBe(false)
    expect(canMergeSubmission(list, 's1')).toBe(false)
  })

  it('格式化绝对提交时间', () => {
    expect(formatSubmissionTime('2026-12-16T03:08:00+00:00')).toMatch(/2026-12-16 \d{2}:\d{2}/)
    expect(formatSubmissionTime('')).toBe('')
  })

  it('开放包只看提交级状态，条目不再参与判定', () => {
    const groups = [{
      submissions: [
        pending('s1', '2026-12-16T10:00:00Z'),
        pending('s2', '2026-12-16T11:00:00Z'),
        accepted('s3', '2026-12-16T12:00:00Z', '2026-12-16T12:05:00Z'),
      ],
    }]
    expect(unresolvedOpenSubmissionIds(groups)).toEqual(['s1', 's2'])
  })

  it('accepted 但未发布不算「开放」——它在等发布，不是在等审合', () => {
    expect(isOpenSubmission(accepted('s1', '2026-12-16T10:00:00Z', '2026-12-16T10:05:00Z'))).toBe(false)
    expect(isOpenSubmission(pending('s2', '2026-12-16T11:00:00Z'))).toBe(true)
  })
})

describe('isPublished · 由时间推导（§11.2）', () => {
  const resolved = '2026-12-16T10:05:00Z'

  it('accepted 且 resolved_at 早于 updated_at → 已发布', () => {
    expect(isPublished(accepted('s1', '2026-12-16T10:00:00Z', resolved), '2026-12-16T11:00:00Z'))
      .toBe(true)
  })

  it('accepted 但 resolved_at 晚于 updated_at → 待发布', () => {
    expect(isPublished(accepted('s1', '2026-12-16T10:00:00Z', '2026-12-16T12:00:00Z'), resolved))
      .toBe(false)
  })

  it('非 accepted 一律不算已发布', () => {
    expect(isPublished(pending('s1', '2026-12-16T10:00:00Z'), '2026-12-16T11:00:00Z')).toBe(false)
    expect(isPublished(rejected('s2', '2026-12-16T10:00:00Z', resolved), '2026-12-16T11:00:00Z'))
      .toBe(false)
  })

  it('缺少任一时间戳时不下结论', () => {
    expect(isPublished(accepted('s1', '2026-12-16T10:00:00Z', resolved), null)).toBe(false)
    expect(isPublished({ ...accepted('s1', '2026-12-16T10:00:00Z', resolved), resolvedAt: null }, resolved))
      .toBe(false)
  })
})

describe('reviewProgress · 状态条进度', () => {
  it('pending 与 accepted 互不重叠，不需要相减', () => {
    const list = [
      pending('s1', '2026-12-16T10:00:00Z', 3),
      accepted('s2', '2026-12-16T09:00:00Z', '2026-12-16T09:30:00Z', 2),
    ]
    // updated_at 还没推进 → s2 是「待发布」
    expect(reviewProgress(list, '2026-12-16T09:00:00Z'))
      .toEqual({ merged: 2, remaining: 3, unpublished: 2, published: 0 })
  })

  it('发布后同一批包从待发布变成已发布', () => {
    const list = [accepted('s2', '2026-12-16T09:00:00Z', '2026-12-16T09:30:00Z', 2)]
    expect(reviewProgress(list, '2026-12-16T10:00:00Z'))
      .toEqual({ merged: 2, remaining: 0, unpublished: 0, published: 1 })
  })

  it('空列表 / 缺字段不报错', () => {
    expect(reviewProgress()).toEqual({ merged: 0, remaining: 0, unpublished: 0, published: 0 })
    expect(reviewProgress([{ id: 'x' }], null))
      .toEqual({ merged: 0, remaining: 0, unpublished: 0, published: 0 })
  })

  it('部分处理显示已合并 / 待合并，全部处理显示待发布', () => {
    expect(reviewProgressLabel({ merged: 1, remaining: 2 })).toBe('1 条已合并，2 条待合并')
    expect(reviewProgressLabel({ merged: 3, remaining: 0 })).toBe('3 条已合并，待发布')
  })
})
