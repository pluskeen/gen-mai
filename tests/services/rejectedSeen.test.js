import { beforeEach, describe, expect, it } from 'vitest'
import {
  markRejectedSeen,
  unreadRejectedCount,
} from '../../src/services/rejectedSeen.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

describe('rejectedSeen · 已读拒绝', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('未读拒绝计入提示，标记后不再计入', () => {
    const submissions = [
      { id: 'r1', status: 'rejected' },
      { id: 'p1', status: 'pending' },
    ]
    expect(unreadRejectedCount(submissions, 't1')).toBe(1)
    markRejectedSeen('t1', ['r1'])
    expect(unreadRejectedCount(submissions, 't1')).toBe(0)
    expect(unreadRejectedCount([{ id: 'r2', status: 'rejected' }], 't1')).toBe(1)
  })

  it('没有可标记的拒绝 id 时不写盘（不凭空建 key）', () => {
    markRejectedSeen('t1', [])
    expect(localStorage.getItem('zu_pu_rejected_seen_t1')).toBeNull()

    markRejectedSeen('t1', [null, undefined, '', 0])
    expect(localStorage.getItem('zu_pu_rejected_seen_t1')).toBeNull()

    markRejectedSeen('', ['r1'])
    expect(localStorage.length).toBe(0)
  })

  it('空列表不覆盖已有已读记录', () => {
    markRejectedSeen('t1', ['r1'])
    markRejectedSeen('t1', [])
    expect(unreadRejectedCount([{ id: 'r1', status: 'rejected' }], 't1')).toBe(0)
  })
})
