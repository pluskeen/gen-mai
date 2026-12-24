import { describe, expect, it } from 'vitest'
import {
  canMergeSubmission,
  formatSubmissionTime,
  isOpenSubmission,
  reviewProgress,
  reviewProgressLabel,
  sortSubmissionsAsc,
} from '../../src/services/changeReviewOrder.js'

const pending = (id, createdAt) => ({ id, status: 'pending', createdAt })
const accepted = (id, createdAt) => ({ id, status: 'accepted', createdAt, resolvedAt: createdAt })
const rejected = (id, createdAt) => ({ id, status: 'rejected', createdAt, resolvedAt: createdAt })

describe('open 判定与同作者顺序', () => {
  it('只有 pending 算开放', () => {
    expect(isOpenSubmission(pending('s1'))).toBe(true)
    expect(isOpenSubmission(accepted('s1'))).toBe(false)
    expect(isOpenSubmission(rejected('s1'))).toBe(false)
    expect(isOpenSubmission(null)).toBe(false)
  })

  it('组内按提交时间正序', () => {
    const list = [
      pending('late', '2026-12-16T12:00:00.000Z'),
      pending('early', '2026-12-16T10:00:00.000Z'),
    ]
    expect(sortSubmissionsAsc(list).map(s => s.id)).toEqual(['early', 'late'])
  })

  it('同作者仅最早开放包可合并', () => {
    const list = [
      pending('early', '2026-12-16T10:00:00.000Z'),
      pending('late', '2026-12-16T12:00:00.000Z'),
    ]
    expect(canMergeSubmission(list, 'early')).toBe(true)
    expect(canMergeSubmission(list, 'late')).toBe(false)
  })

  it('更早的包已结案后，下一笔变成可合并', () => {
    const list = [
      accepted('early', '2026-12-16T10:00:00.000Z'),
      pending('late', '2026-12-16T12:00:00.000Z'),
    ]
    expect(canMergeSubmission(list, 'late')).toBe(true)
  })
})

describe('formatSubmissionTime', () => {
  it('无值返回空串', () => {
    expect(formatSubmissionTime(null)).toBe('')
  })
  it('非法值原样返回', () => {
    expect(formatSubmissionTime('not-a-date')).toBe('not-a-date')
  })
})

describe('reviewProgress · 状态条进度', () => {
  it('pending 只计入待合并，accepted / rejected 分别计入', () => {
    const list = [
      { status: 'pending', total: 3 },
      { status: 'accepted', total: 2 },
      { status: 'rejected', total: 5 },
    ]
    expect(reviewProgress(list)).toEqual({ merged: 2, rejected: 5, remaining: 3 })
  })

  it('本机已接受 / 已拒绝的 pending 分别计入两边（内容还没上云）', () => {
    const list = [
      { id: 'a', status: 'pending', total: 3 },
      { id: 'b', status: 'pending', total: 4 },
      { id: 'c', status: 'pending', total: 2 },
    ]
    expect(reviewProgress(list, ['a'], ['c']))
      .toEqual({ merged: 3, rejected: 2, remaining: 4 })
  })

  it('缺 total 时退回 items 长度', () => {
    expect(reviewProgress([{ status: 'pending', items: [1, 2] }]))
      .toEqual({ merged: 0, rejected: 0, remaining: 2 })
  })

  it('空列表 / 缺字段不报错', () => {
    expect(reviewProgress()).toEqual({ merged: 0, rejected: 0, remaining: 0 })
    expect(reviewProgress([{}])).toEqual({ merged: 0, rejected: 0, remaining: 0 })
  })
})

describe('reviewProgressLabel · 文案', () => {
  it('还有待合并', () => {
    expect(reviewProgressLabel({ merged: 2, remaining: 3 })).toBe('2 条已处理，3 条待合并')
  })
  it('有拒绝时分别说明', () => {
    expect(reviewProgressLabel({ merged: 2, rejected: 1, remaining: 3 }))
      .toBe('2 条已合并、1 条已拒绝，3 条待合并')
  })
  it('全部有决定但未同步', () => {
    expect(reviewProgressLabel({ merged: 2, rejected: 0, remaining: 0 }))
      .toBe('2 条已处理，待同步')
  })
  it('什么都没处理', () => {
    expect(reviewProgressLabel({})).toBe('与云端一致')
  })
})
