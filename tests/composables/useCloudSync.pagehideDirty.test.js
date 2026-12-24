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
