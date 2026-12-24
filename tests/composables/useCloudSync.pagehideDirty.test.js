import { ElMessageBox } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'

/**
 * 关页只落本地。下次登录若时间戳已对齐，仍须把未推送改动补上云。
 */

const msg = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('element-plus', () => ({
  ElMessage: msg,
  ElMessageBox: { confirm: vi.fn() },
}))

const svc = vi.hoisted(() => ({
  fetchCloudTrees: vi.fn(),
  getCloudCounts: vi.fn(),
  getCloudUpdatedAt: vi.fn(),
  getLocalCloudTs: vi.fn(),
  pullTree: vi.fn(),
  pushTree: vi.fn(),
  setLocalCloudTs: vi.fn(),
  setLocalCloudHash: vi.fn(),
  updateTreeMeta: vi.fn(),
  SyncConflictError: class SyncConflictError extends Error {},
  TreePayloadInvalidError: class TreePayloadInvalidError extends Error {},
}))

vi.mock('../../src/services/syncService.js', () => svc)
vi.mock('../../src/services/historyService.js', () => ({
  isHistoryPaused: vi.fn(() => false),
  localDataSummary: vi.fn(() => ({ members: 2, relationships: 0 })),
  pushSnapshot: vi.fn(),
}))

import { useCloudSync } from '../../src/composables/useCloudSync.js'
import { isLocalCloudDirty, markLocalCloudDirty } from '../../src/services/cloudDirty.js'
import {
  addAcceptedSubmissions,
  addRejectedSubmissions,
  getAcceptedSubmissions,
} from '../../src/services/localReviewDecisions.js'
import { useAuthStore } from '../../src/stores/authStore.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const OWNER = '11111111-1111-1111-1111-111111111111'
const CLOUD_TS = '2026-12-18T08:56:51.832945+00:00'
const MEMBERS = [{ id: 1, name: '甲' }]

async function drain() {
  for (let i = 0; i < 40; i++) {
    await nextTick()
    await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
  }
}

function seedTree(id, members = MEMBERS) {
  localStorage.setItem(
    `zu_pu_tree_${id}`,
    JSON.stringify({ members, relationships: [], titleAliases: {} }),
  )
}

function cloudTree(id) {
  return {
    id,
    name: '我的谱',
    user_id: OWNER,
    my_role: 'owner',
    updated_at: CLOUD_TS,
    date_calendar: 'solar',
    marriage_policy: 'plural',
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  setActivePinia(createPinia())
  svc.pushTree.mockResolvedValue({ updatedAt: '2026-12-18T09:00:00.000001+00:00' })
  svc.getCloudCounts.mockResolvedValue({ members: 1, relationships: 0 })
  svc.getCloudUpdatedAt.mockResolvedValue(CLOUD_TS)
  svc.getLocalCloudTs.mockReturnValue(CLOUD_TS)
  svc.fetchCloudTrees.mockResolvedValue([])
  ElMessageBox.confirm.mockRejectedValue('close')
})

afterEach(async () => {
  await drain()
  await new Promise((r) => setTimeout(r, 600))
})

describe('关页未推送 · 登录补传', () => {
  it('owner 编辑后立刻记下脏标记', async () => {
    const auth = useAuthStore()
    const list = useTreeListStore()
    const tree = useTreeStore()
    auth.user = { id: OWNER, email: 'o@t.com' }

    const scope = effectScope()
    scope.run(() => useCloudSync())

    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    svc.fetchCloudTrees.mockResolvedValue([cloudTree(id)])
    list.switchTree(id)
    tree.loadTree(id)
    await drain()

    expect(isLocalCloudDirty(id)).toBe(false)

    tree.members.push({ id: 2, name: '乙' })
    await nextTick()

    expect(isLocalCloudDirty(id)).toBe(true)
    scope.stop()
  })

  it('时间戳已对齐但有脏标记：登录时补传，并带上乐观锁基准', async () => {
    const list = useTreeListStore()
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id, [{ id: 1, name: '甲' }, { id: 2, name: '乙' }])
    list.switchTree(id)
    markLocalCloudDirty(id)

    svc.fetchCloudTrees.mockResolvedValue([cloudTree(id)])
    const auth = useAuthStore()
    auth.user = { id: OWNER, email: 'o@t.com' }
    useCloudSync()
    await drain()

    expect(svc.pushTree).toHaveBeenCalled()
    const call = svc.pushTree.mock.calls.find((c) => c[0] === id)
    expect(call).toBeTruthy()
    expect(call[3]).toBe(CLOUD_TS)
    expect(call[2].members.map((m) => m.id)).toEqual([1, 2])
    expect(isLocalCloudDirty(id)).toBe(false)
  })

  it('时间戳已对齐且没有脏标记：登录不补传', async () => {
    const list = useTreeListStore()
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    list.switchTree(id)

    svc.fetchCloudTrees.mockResolvedValue([cloudTree(id)])
    const auth = useAuthStore()
    auth.user = { id: OWNER, email: 'o@t.com' }
    useCloudSync()
    await drain()

    expect(svc.pushTree).not.toHaveBeenCalled()
  })

  it('有本机已处理的提交时登录补传照常进行，并一并结案', async () => {
    const list = useTreeListStore()
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id, [{ id: 1, name: '甲' }, { id: 2, name: '乙' }])
    list.switchTree(id)
    markLocalCloudDirty(id)
    addAcceptedSubmissions(id, ['sub-1'])
    addRejectedSubmissions(id, [{ id: 'sub-2', note: '重复' }])

    svc.fetchCloudTrees.mockResolvedValue([cloudTree(id)])
    const auth = useAuthStore()
    auth.user = { id: OWNER, email: 'o@t.com' }
    useCloudSync()
    await drain()

    expect(svc.pushTree).toHaveBeenCalled()
    const call = svc.pushTree.mock.calls.find((c) => c[0] === id)
    expect(call[4]).toMatchObject({
      resolvingSubmissionIds: ['sub-1'],
      rejectingSubmissions: [{ id: 'sub-2', note: '重复' }],
    })
    expect(isLocalCloudDirty(id)).toBe(false)
    expect(getAcceptedSubmissions(id)).toEqual([])
  })
})

describe('预览还原后不误推 · suppression 不残留', () => {
  /**
   * 取消预览会整图还原，watcher 会再跑一次；那一次要跳过云同步
   * （否则等于把「内容没变」也推一次，推进云端版本号）。
   * 但 markLocalCloudDirty 仍应照常记下 —— 同步跳过不代表「没有未推送改动」。
   *
   * 回归点：suppression 是一次性的，必须被那一次 watcher 消费掉；
   * 若残留，之后第一次真实编辑会被误判成「预览还原」，永远不同步。
   */
  it('取消预览 → 不推送、但脏标记记下；随后真实编辑能正常同步', async () => {
    const auth = useAuthStore()
    const list = useTreeListStore()
    const tree = useTreeStore()
    auth.user = { id: OWNER, email: 'o@t.com' }

    const scope = effectScope()
    scope.run(() => useCloudSync())

    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    svc.fetchCloudTrees.mockResolvedValue([cloudTree(id)])
    list.switchTree(id)
    tree.loadTree(id)
    await drain()
    vi.clearAllMocks()
    svc.getCloudCounts.mockResolvedValue({ members: 1, relationships: 0 })
    svc.getCloudUpdatedAt.mockResolvedValue(CLOUD_TS)
    svc.getLocalCloudTs.mockReturnValue(CLOUD_TS)
    svc.pushTree.mockResolvedValue({ updatedAt: '2026-12-18T09:00:00.000001+00:00' })

    // 模拟一次预览：登记预览态 → 临时改内存 → 还原 → 退出预览
    const { useChangeReviewStore } = await import('../../src/stores/changeReviewStore.js')
    const { exitPreview } = await import('../../src/services/previewSyncSuppression.js')
    const reviewStore = useChangeReviewStore()
    const snapshot = { members: [{ id: 1, name: '甲' }], relationships: [], titleAliases: {} }
    reviewStore.setPreview(id, 'sub-1', {}, snapshot)
    tree.members = [{ id: 1, name: '甲' }, { id: 9, name: '预览的人' }]
    await nextTick()
    exitPreview({ treeStore: tree, reviewStore }, { treeId: id, snapshot })
    await drain()

    // 预览与还原都不落盘：磁盘上仍是正式内容（预览不能污染本地副本）
    const onDisk = JSON.parse(localStorage.getItem(`zu_pu_tree_${id}`))
    expect(onDisk.members.map((m) => m.id)).toEqual([1])

    expect(svc.pushTree).not.toHaveBeenCalled()

    // 之后一次真实编辑必须照常推云（预期是方法被调用）
    tree.members.push({ id: 2, name: '乙' })
    await drain()
    await new Promise((r) => setTimeout(r, 900))

    expect(svc.pushTree).toHaveBeenCalled()
    // 真实编辑必须落盘（抑制标记不能被误用在这一轮）
    const afterEdit = JSON.parse(localStorage.getItem(`zu_pu_tree_${id}`))
    expect(afterEdit.members.map((m) => m.id)).toEqual([1, 2])
    scope.stop()
  })
})
