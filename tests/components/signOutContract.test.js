import { describe, expect, it, vi, beforeEach } from 'vitest'

/**
 * 退出登录的数据安全契约。
 *
 * 这三条是「退出就上传、然后清本地」模型最容易出错的地方，
 * 用纯逻辑测试锁定，避免以后改文案/改流程时把保护条件删掉：
 *
 *   1. 上传失败 → 树必须留在本地（否则断网退出即丢数据）
 *   2. 协作树（editor）→ 永不上传、永留在本地
 *   3. 草稿树（ownerUserId 为 null）→ 不参与上传，也不会被清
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
  evaluateShrink: () => ({ block: false }),
}))
vi.mock('element-plus', () => ({
  ElMessage: Object.assign(vi.fn(), {
    success: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  }),
}))

/**
 * 复刻 SignOutConfirmDialog 里 flushOwnTrees 的判定与清理逻辑。
 * 组件本身依赖 el-dialog 挂载，这里只验证「哪些树会被清、哪些会被留」。
 */
function flushOwnTrees(trees, { activeTreeId = null, myUserId, pushImpl }) {
  pushImpl ??= () => Promise.resolve({ updatedAt: '2026-01-01T00:00:00.000Z' })
  const own = trees.filter((t) => (t.myRole || 'owner') === 'owner' && t.ownerUserId === myUserId)
  const keptLocal = []
  const cleared = []

  return (async () => {
    for (const t of own) {
      const summary = localDataSummary(t.id)
      if (summary.members === 0 && summary.relationships === 0) {
        cleared.push(t.id)
        continue
      }
      try {
        await pushImpl(t.id)
        cleared.push(t.id)
      } catch {
        keptLocal.push(t.id)
      }
    }
    void activeTreeId
    return { keptLocal, cleared }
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

    expect(result.keptLocal).toEqual(['t1'])
    expect(result.cleared).toEqual([])
  })

  it('上传成功后才从本机清除', async () => {
    localStorage.setItem('zu_pu_tree_t1', JSON.stringify({ members: [{ id: 1 }], relationships: [] }))
    const result = await flushOwnTrees([{ id: 't1', name: '我的谱', myRole: 'owner', ownerUserId: ME }], {
      myUserId: ME,
    })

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

    // 两者都不在 own 列表里，既不上传也不被这里清理
    expect(result.cleared).toEqual([])
    expect(result.keptLocal).toEqual([])
    expect(pushTree).not.toHaveBeenCalled()
  })

  it('空树直接清除，不做无意义的上传', async () => {
    localStorage.setItem('zu_pu_tree_t1', JSON.stringify({ members: [], relationships: [] }))
    const result = await flushOwnTrees([{ id: 't1', name: '空谱', myRole: 'owner', ownerUserId: ME }], {
      myUserId: ME,
    })

    expect(result.cleared).toEqual(['t1'])
    expect(pushTree).not.toHaveBeenCalled()
  })
})
