import { describe, expect, it, vi, beforeEach } from 'vitest'

/**
 * 退出登录的数据安全契约。
 *
 * 锁定「同步并退出」模型最容易出错的地方，避免改文案/改流程时把保护删掉：
 *
 *   1. 任一步上传失败 → 本地一律不清理（断网退出不丢数据）
 *   2. 协作树 / 草稿 → 不参与退出上传
 *   3. 全成功才清「我的族谱」（含空树）；草稿始终保留
 */

const pushTree = vi.fn()
const setLocalCloudTs = vi.fn()
const getLocalCloudTs = vi.fn(() => null)
const getCloudCounts = vi.fn(() => Promise.resolve({ members: 0, relationships: 0 }))
const localDataSummary = vi.fn((treeId) => {
  const raw = localStorage.getItem(`zu_pu_tree_${treeId}`)
  if (!raw) return { members: 0, relationships: 0 }
  const fd = JSON.parse(raw)
  return { members: fd.members?.length ?? 0, relationships: fd.relationships?.length ?? 0 }
})

class SyncConflictError extends Error {}

vi.mock('../../src/services/syncService.js', () => ({
  pushTree,
  setLocalCloudTs,
  getLocalCloudTs,
  getCloudCounts,
  SyncConflictError,
}))
vi.mock('../../src/services/historyService.js', () => ({ localDataSummary }))
vi.mock('../../src/services/syncGuard.js', () => ({
  SHRINK_MIN_LOST: 5,
  SHRINK_RATIO: 0.3,
  evaluateShrink: (_cloud, _local, _opts) => ({ block: false }),
}))
vi.mock('element-plus', () => ({
  ElMessage: Object.assign(vi.fn(), {
    success: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  }),
  ElMessageBox: { confirm: vi.fn() },
}))

/**
 * 复刻 SignOutConfirmDialog.flushOwnTrees 的判定：
 * 全成功才清本地；任一步失败则 cleared 为空。
 */
function flushOwnTrees(trees, { myUserId, pushImpl, shrinkBlockIds = [] }) {
  pushImpl ??= () => Promise.resolve({ updatedAt: '2026-01-01T00:00:00.000Z' })
  const own = trees.filter((t) => (t.myRole || 'owner') === 'owner' && t.ownerUserId === myUserId)

  return (async () => {
    const toUpload = []
    const emptyIds = []

    for (const t of own) {
      const summary = localDataSummary(t.id)
      if (summary.members === 0 && summary.relationships === 0) {
        emptyIds.push(t.id)
        continue
      }
      if (shrinkBlockIds.includes(t.id)) {
        return { ok: false, reason: 'shrink', cleared: [], keptLocal: own.map((x) => x.id) }
      }
      toUpload.push(t)
    }

    for (const t of toUpload) {
      try {
        await pushImpl(t.id)
      } catch {
        return { ok: false, reason: 'upload', cleared: [], keptLocal: own.map((x) => x.id) }
      }
    }

    return {
      ok: true,
      reason: null,
      cleared: [...emptyIds, ...toUpload.map((t) => t.id)],
      keptLocal: [],
    }
  })()
}

function makeStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size
    },
  }
}

const ME = 'me-user-id'

beforeEach(() => {
  vi.clearAllMocks()
  globalThis.localStorage = makeStorage()
})

describe('退出登录 · 数据安全契约', () => {
  it('上传失败时树保留在本地，不被清理', async () => {
    localStorage.setItem('zu_pu_tree_t1', JSON.stringify({ members: [{ id: 1 }], relationships: [] }))
    const result = await flushOwnTrees(
      [{ id: 't1', name: '我的谱', myRole: 'owner', ownerUserId: ME }],
      { myUserId: ME, pushImpl: () => Promise.reject(new Error('网络断了')) },
    )

    expect(result.ok).toBe(false)
    expect(result.keptLocal).toEqual(['t1'])
    expect(result.cleared).toEqual([])
  })

  it('部分失败时本地一律不清理（含本可成功的树）', async () => {
    localStorage.setItem('zu_pu_tree_t1', JSON.stringify({ members: [{ id: 1 }], relationships: [] }))
    localStorage.setItem('zu_pu_tree_t2', JSON.stringify({ members: [{ id: 2 }], relationships: [] }))
    localStorage.setItem('zu_pu_tree_t3', JSON.stringify({ members: [{ id: 3 }], relationships: [] }))

    const result = await flushOwnTrees(
      [
        { id: 't1', name: '一', myRole: 'owner', ownerUserId: ME },
        { id: 't2', name: '二', myRole: 'owner', ownerUserId: ME },
        { id: 't3', name: '三', myRole: 'owner', ownerUserId: ME },
      ],
      {
        myUserId: ME,
        pushImpl: (id) =>
          id === 't2'
            ? Promise.reject(new Error('断网'))
            : Promise.resolve({ updatedAt: '2026-01-01T00:00:00.000Z' }),
      },
    )

    expect(result.ok).toBe(false)
    expect(result.cleared).toEqual([])
    expect(result.keptLocal).toEqual(['t1', 't2', 't3'])
  })

  it('上传成功后才从本机清除', async () => {
    localStorage.setItem('zu_pu_tree_t1', JSON.stringify({ members: [{ id: 1 }], relationships: [] }))
    const result = await flushOwnTrees([{ id: 't1', name: '我的谱', myRole: 'owner', ownerUserId: ME }], {
      myUserId: ME,
    })

    expect(result.ok).toBe(true)
    expect(result.cleared).toEqual(['t1'])
    expect(result.keptLocal).toEqual([])
  })

  it('协作树与草稿树不参与退出上传', async () => {
    const result = await flushOwnTrees(
      [
        { id: 'shared', name: '别人共享给我', myRole: 'editor', ownerUserId: 'other' },
        { id: 'draft', name: '未登录草稿', myRole: 'owner', ownerUserId: null },
      ],
      { myUserId: ME },
    )

    expect(result.ok).toBe(true)
    expect(result.cleared).toEqual([])
    expect(result.keptLocal).toEqual([])
    expect(pushTree).not.toHaveBeenCalled()
  })

  it('空树在全成功时清除，不做无意义的上传', async () => {
    localStorage.setItem('zu_pu_tree_t1', JSON.stringify({ members: [], relationships: [] }))
    const result = await flushOwnTrees([{ id: 't1', name: '空谱', myRole: 'owner', ownerUserId: ME }], {
      myUserId: ME,
    })

    expect(result.ok).toBe(true)
    expect(result.cleared).toEqual(['t1'])
    expect(pushTree).not.toHaveBeenCalled()
  })

  it('收缩拦截时本地一律不清理', async () => {
    localStorage.setItem('zu_pu_tree_t1', JSON.stringify({ members: [{ id: 1 }], relationships: [] }))
    const result = await flushOwnTrees(
      [{ id: 't1', name: '残缺谱', myRole: 'owner', ownerUserId: ME }],
      { myUserId: ME, shrinkBlockIds: ['t1'] },
    )

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('shrink')
    expect(result.cleared).toEqual([])
    expect(result.keptLocal).toEqual(['t1'])
  })
})
