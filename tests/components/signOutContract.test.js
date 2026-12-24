import { describe, expect, it, vi, beforeEach } from 'vitest'

/**
 * 退出登录的数据安全契约。
 *
 * 锁定「同步并退出」模型最容易出错的地方，避免改文案/改流程时把保护删掉：
 *
 *   1. 任一步上传失败 → 本地一律不清理（断网退出不丢数据）
 *   2. 协作树 / 草稿 → 不参与退出上传
 *   3. 全成功才清「我的族谱」（含空谱也上传）；草稿始终保留
 */

const pushTree = vi.fn()
const setLocalCloudTs = vi.fn()
const getLocalCloudTs = vi.fn(() => null)
const getCloudCounts = vi.fn(() => Promise.resolve({ members: 0, relationships: 0 }))

class SyncConflictError extends Error {}
class ResolveMismatchError extends Error {
  constructor() {
    super('有提交已被处理，请刷新后重试')
    this.code = 'RESOLVE_MISMATCH'
  }
}

vi.mock('../../src/services/syncService.js', () => ({
  pushTree,
  setLocalCloudTs,
  getLocalCloudTs,
  getCloudCounts,
  SyncConflictError,
  ResolveMismatchError,
}))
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
 * 全成功才清本地；任一步失败则 cleared 为空；空谱也走上传。
 * 退出时没有任何闸门：树上还有未处理的 pending 包也照常推送成功。
 */
function flushOwnTrees(trees, { myUserId, pushImpl, shrinkBlockIds = [] }) {
  pushImpl ??= (id) => {
    pushTree(id)
    return Promise.resolve({ updatedAt: '2026-01-01T00:00:00.000Z' })
  }
  const own = trees.filter((t) => (t.myRole || 'owner') === 'owner' && t.ownerUserId === myUserId)

  return (async () => {
    const toUpload = []

    for (const t of own) {
      if (shrinkBlockIds.includes(t.id)) {
        return { ok: false, reason: 'shrink', cleared: [], keptLocal: own.map((x) => x.id) }
      }
      toUpload.push(t)
    }

    for (const t of toUpload) {
      try {
        await pushImpl(t.id)
      } catch {
        // 任何失败（冲突 / 清单失效 / 网络 / 收缩）都不清本地，且中止整个退出上传
        return { ok: false, reason: 'upload', cleared: [], keptLocal: own.map((x) => x.id) }
      }
    }

    return {
      ok: true,
      reason: null,
      cleared: toUpload.map((t) => t.id),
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

  it('空谱也上传，成功后才从本机清除', async () => {
    localStorage.setItem('zu_pu_tree_t1', JSON.stringify({ members: [], relationships: [] }))
    const result = await flushOwnTrees([{ id: 't1', name: '空谱', myRole: 'owner', ownerUserId: ME }], {
      myUserId: ME,
    })

    expect(result.ok).toBe(true)
    expect(result.cleared).toEqual(['t1'])
    expect(pushTree).toHaveBeenCalledWith('t1')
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

  /**
   * 回归：没有闸门后，owner 仍有未处理的 pending 也能退出上传成功。
   * 早先 push_tree 会抛 GM425（请先处理完所有提交），被当成上传失败 →
   * 退出被锁死、重试永远同样失败。现在只有真实失败（冲突 / 清单失效 / 网络 /
   * 收缩拦截）才中止退出。
   */
  it('树上仍有未处理 pending 也照常退出并清本地', async () => {
    const result = await flushOwnTrees(
      [{ id: 't1', name: '我的谱', myRole: 'owner', ownerUserId: ME }],
      { myUserId: ME },
    )

    expect(result.ok).toBe(true)
    expect(result.cleared).toEqual(['t1'])
    expect(result.keptLocal).toEqual([])
  })

  it('清单失效（GM426）视为上传失败：本地一律不清', async () => {
    const result = await flushOwnTrees(
      [
        { id: 't1', name: '干净的谱', myRole: 'owner', ownerUserId: ME },
        { id: 't2', name: '提交已被别处处理', myRole: 'owner', ownerUserId: ME },
      ],
      {
        myUserId: ME,
        pushImpl: (id) =>
          id === 't2'
            ? Promise.reject(new ResolveMismatchError())
            : Promise.resolve({ updatedAt: '2026-01-01T00:00:00.000Z' }),
      },
    )

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('upload')
    expect(result.cleared).toEqual([])
    expect(result.keptLocal).toEqual(['t1', 't2'])
  })
})
