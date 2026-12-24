import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  listChanges: vi.fn(),
}))

vi.mock('../../src/services/changeSubmit.js', () => api)

const { listAllChanges } = await import('../../src/services/changeList.js')

describe('listAllChanges · 翻页', () => {
  beforeEach(() => {
    api.listChanges.mockReset()
  })

  it('editor 会跟 nextCursor 拉完所有页', async () => {
    api.listChanges
      .mockResolvedValueOnce({
        role: 'editor',
        updatedAt: 't1',
        submissions: [{ id: 's2', status: 'pending' }],
        nextCursor: 'c1',
      })
      .mockResolvedValueOnce({
        role: 'editor',
        updatedAt: 't1',
        submissions: [{ id: 's1', status: 'rejected' }],
        nextCursor: null,
      })

    const data = await listAllChanges({ treeId: 'tree-1' })
    expect(api.listChanges).toHaveBeenCalledTimes(2)
    expect(api.listChanges.mock.calls[1][0].cursor).toBe('c1')
    expect(data.submissions.map(s => s.id)).toEqual(['s2', 's1'])
  })

  it('owner 跨页按作者合并，只留 pending（accepted 已登案不再出现）', async () => {
    api.listChanges
      .mockResolvedValueOnce({
        role: 'owner',
        updatedAt: '2026-12-20T00:00:00.000000+00:00',
        groups: [{
          authorId: 'e1',
          submissions: [{ id: 'p2', status: 'pending', createdAt: '2' }],
        }],
        nextCursor: 'c1',
      })
      .mockResolvedValueOnce({
        role: 'owner',
        updatedAt: '2026-12-20T00:00:00.000000+00:00',
        groups: [{
          authorId: 'e1',
          submissions: [
            { id: 'p1', status: 'pending', createdAt: '1' },
            { id: 'old', status: 'accepted', resolvedAt: '2026-12-19T00:00:00.000000+00:00' },
          ],
        }],
        nextCursor: null,
      })

    const data = await listAllChanges({ treeId: 'tree-1' })
    expect(data.groups).toHaveLength(1)
    expect(data.groups[0].submissions.map(s => s.id)).toEqual(['p2', 'p1'])
  })
})
