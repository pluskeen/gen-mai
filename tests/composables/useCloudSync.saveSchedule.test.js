import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick } from 'vue'

/**
 * 本地落盘与云同步的调度契约。
 *
 * 背景：两者曾经共用一个 500ms 定时器，导致
 *   1. 刷新/关页会丢掉最后一笔编辑（持久化被无谓地推迟）；
 *   2. 定时器在组件卸载后仍触发，把已删除/已换账号的树推回云端。
 *
 * 现在：本地立即写，云端 800ms 防抖，卸载时收口。
 */

const svc = vi.hoisted(() => ({
  fetchCloudTrees: vi.fn(),
  getCloudCounts: vi.fn(),
  getCloudUpdatedAt: vi.fn(),
  getLocalCloudTs: vi.fn(),
  pullTree: vi.fn(),
  pushTree: vi.fn(),
  setLocalCloudTs: vi.fn(),
  updateTreeMeta: vi.fn(),
  SyncConflictError: class SyncConflictError extends Error {},
  TreePayloadInvalidError: class TreePayloadInvalidError extends Error {},
}))

vi.mock('../../src/services/syncService.js', () => svc)
vi.mock('../../src/services/historyService.js', () => ({
  backupBeforeOverwrite: vi.fn(() => ({ backedUp: false, members: 0, relationships: 0 })),
  isHistoryPaused: vi.fn(() => false),
  localDataSummary: vi.fn(() => ({ members: 1, relationships: 0 })),
  pushSnapshot: vi.fn(),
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

import { useCloudSync } from '../../src/composables/useCloudSync.js'
import { useAuthStore } from '../../src/stores/authStore.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const OWNER = '11111111-1111-1111-1111-111111111111'

function seedTree(id) {
  localStorage.setItem(
    `zu_pu_tree_${id}`,
    JSON.stringify({ members: [{ id: 1, name: '甲' }], relationships: [], titleAliases: {} }),
  )
}

/** 在一个可卸载的 effectScope 里建 useCloudSync（模拟组件生命周期） */
function setupInScope({ loggedIn = true } = {}) {
  setActivePinia(createPinia())
  const auth = useAuthStore()
  const list = useTreeListStore()
  const tree = useTreeStore()
  if (loggedIn) auth.user = { id: OWNER, email: 'o@t.com' }
  const scope = effectScope()
  let sync
  scope.run(() => {
    sync = useCloudSync()
  })
  return { auth, list, tree, sync, scope }
}

/** 直接读 localStorage 里某棵树的人数，判断是否已落盘 */
function persistedMemberCount(treeId) {
  const raw = localStorage.getItem(`zu_pu_tree_${treeId}`)
  if (!raw) return null
  return JSON.parse(raw).members?.length ?? 0
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  svc.pushTree.mockResolvedValue({ updatedAt: '2026-01-01T00:00:00.000Z' })
  svc.getCloudCounts.mockResolvedValue({ members: 0, relationships: 0 })
  svc.getCloudUpdatedAt.mockResolvedValue(null)
  svc.getLocalCloudTs.mockReturnValue(null)
  svc.fetchCloudTrees.mockResolvedValue([])
})

describe('本地落盘 · 必须立即生效，不经过防抖', () => {
  it('改数据后立刻写入 localStorage（不等任何定时器）', async () => {
    const { list, tree } = setupInScope({ loggedIn: false })
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    list.switchTree(id)
    tree.loadTree(id)

    expect(persistedMemberCount(id)).toBe(1)

    tree.members.push({ id: 2, name: '乙' })
    await nextTick()

    // 关键：没有等待 500ms/800ms，落盘已经完成
    expect(persistedMemberCount(id)).toBe(2)
  })

  it('组件卸载后不再有待触发的云同步（定时器不跨生命周期）', async () => {
    const { list, tree, scope } = setupInScope({ loggedIn: true })
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    list.switchTree(id)
    tree.loadTree(id)

    // 先把登录同步那一轮异步链跑完（它会补传本账号的树），
    // 否则它的 await 结果会落在断言之后，混淆「防抖定时器」这个被测对象。
    svc.fetchCloudTrees.mockResolvedValue([
      { id, name: '我的谱', my_role: 'owner', updated_at: '2026-01-01T00:00:00.000Z' },
    ])
    await new Promise((r) => setTimeout(r, 50))
    svc.pushTree.mockClear()

    tree.members.push({ id: 2, name: '乙' })
    await nextTick()

    // 立刻卸载，此时防抖窗口还没到
    scope.stop()

    // 等超过防抖窗口，确认没有任何推送发出
    await new Promise((r) => setTimeout(r, 1000))
    expect(svc.pushTree).not.toHaveBeenCalled()
  })

  it('卸载时会把当前树落盘（不丢最后一笔编辑）', async () => {
    const { list, tree, scope } = setupInScope({ loggedIn: false })
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    list.switchTree(id)
    tree.loadTree(id)

    tree.members.push({ id: 2, name: '乙' })
    tree.members.push({ id: 3, name: '丙' })
    await nextTick()

    scope.stop()
    expect(persistedMemberCount(id)).toBe(3)
  })
})

describe('云同步 · 仍然防抖合并', () => {
  it('连续多次修改只发一次推送', async () => {
    const { list, tree } = setupInScope({ loggedIn: true })
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    list.switchTree(id)
    tree.loadTree(id)

    tree.members.push({ id: 2, name: '乙' })
    await nextTick()
    tree.members.push({ id: 3, name: '丙' })
    await nextTick()
    tree.members.push({ id: 4, name: '丁' })
    await nextTick()

    svc.pushTree.mockClear()
    await new Promise((r) => setTimeout(r, 1000))

    expect(svc.pushTree).toHaveBeenCalledTimes(1)
  })
})

describe('切换族谱 · 不能把刚落盘的改动冲掉', () => {
  it('切换后立刻编辑，新成员不会被异步 loadTree 覆盖', async () => {
    setActivePinia(createPinia())
    const list = useTreeListStore()
    const tree = useTreeStore()

    const a = list.createTree('A', { ownerUserId: OWNER })
    const b = list.createTree('B', { ownerUserId: OWNER })
    seedTree(a)

    const scope = effectScope()
    scope.run(() => useCloudSync())

    // 先切到 A，让 watcher 排入异步加载
    list.switchTree(a)
    // 在 watcher 实际执行前就编辑（模拟用户手快）
    tree.members.push({ id: 2, name: '乙' })
    await nextTick()
    await nextTick()

    // 内存与落盘都应保留这次编辑
    expect(tree.members.map((m) => m.id)).toContain(2)
    expect(persistedMemberCount(a)).toBe(2)

    void b
    scope.stop()
  })
})
