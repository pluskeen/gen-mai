import { ElMessageBox } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

/**
 * owner 对齐必须识别同一毫秒内的微秒推进。
 * `new Date(cloud) > new Date(local)` 会把这种差异当成「没更新」，该弹的冲突不弹。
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
import {
  addAcceptedSubmissions,
  addRejectedSubmissions,
  getAcceptedSubmissions,
  getRejectedSubmissions,
} from '../../src/services/localReviewDecisions.js'
import { useAuthStore } from '../../src/stores/authStore.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const OWNER = '11111111-1111-1111-1111-111111111111'
const LOCAL_TS = '2026-12-18T08:56:51.832100+00:00'
const CLOUD_TS = '2026-12-18T08:56:51.832945+00:00'
const MEMBERS = [{ id: 1, name: '甲' }, { id: 2, name: '乙' }]

async function drain() {
  for (let i = 0; i < 40; i++) {
    await nextTick()
    await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
  }
}

function seedTree(id) {
  localStorage.setItem(
    `zu_pu_tree_${id}`,
    JSON.stringify({ members: MEMBERS, relationships: [], titleAliases: {} }),
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  setActivePinia(createPinia())
  svc.pushTree.mockResolvedValue({ updatedAt: CLOUD_TS })
  svc.getCloudCounts.mockResolvedValue({ members: 2, relationships: 0 })
  svc.getCloudUpdatedAt.mockResolvedValue(null)
  svc.getLocalCloudTs.mockReturnValue(null)
  svc.fetchCloudTrees.mockResolvedValue([])
  svc.pullTree.mockResolvedValue({
    members: MEMBERS,
    relationships: [],
    titleAliases: {},
    updatedAt: CLOUD_TS,
    contentHash: 'hash-cloud',
  })
  ElMessageBox.confirm.mockRejectedValue('close')
})

afterEach(async () => {
  await drain()
  await new Promise((r) => setTimeout(r, 600))
})

describe('owner 对齐 · 微秒时间戳', () => {
  it('Date 会把这对时间戳当成同一时刻', () => {
    expect(new Date(CLOUD_TS) > new Date(LOCAL_TS)).toBe(false)
  })

  it('手动同步：同一毫秒内云端更新仍弹出冲突，不直接推送', async () => {
    const auth = useAuthStore()
    const list = useTreeListStore()
    const treeStore = useTreeStore()
    auth.user = { id: OWNER, email: 'o@t.com' }
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    list.switchTree(id)
    treeStore.loadTree(id)

    // 先让登录同步把本机当成已对齐，避免「云端没有」触发静默补传
    svc.fetchCloudTrees.mockResolvedValue([{
      id,
      name: '我的谱',
      user_id: OWNER,
      my_role: 'owner',
      updated_at: LOCAL_TS,
      date_calendar: 'solar',
      marriage_policy: 'plural',
    }])
    svc.getCloudUpdatedAt.mockResolvedValue(LOCAL_TS)
    svc.getLocalCloudTs.mockReturnValue(LOCAL_TS)
    const sync = useCloudSync()
    await drain()
    vi.clearAllMocks()
    svc.pushTree.mockResolvedValue({ updatedAt: CLOUD_TS })
    ElMessageBox.confirm.mockRejectedValue('close')

    svc.getCloudUpdatedAt.mockResolvedValue(CLOUD_TS)
    svc.getLocalCloudTs.mockReturnValue(LOCAL_TS)

    await sync.handleManualSync()

    expect(ElMessageBox.confirm).toHaveBeenCalled()
    const [message] = ElMessageBox.confirm.mock.calls.at(-1)
    expect(message).toContain('云端有更新的版本')
    expect(svc.pushTree).not.toHaveBeenCalled()
    expect(svc.pullTree).not.toHaveBeenCalled()
  })

  it('登录同步：同一毫秒内云端更新仍询问用云端还是本机', async () => {
    const list = useTreeListStore()
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    list.switchTree(id)

    svc.fetchCloudTrees.mockResolvedValue([{
      id,
      name: '我的谱',
      user_id: OWNER,
      my_role: 'owner',
      updated_at: CLOUD_TS,
      date_calendar: 'solar',
      marriage_policy: 'monogamy',
    }])
    svc.getLocalCloudTs.mockReturnValue(LOCAL_TS)
    svc.getCloudUpdatedAt.mockResolvedValue(CLOUD_TS)

    const auth = useAuthStore()
    auth.user = { id: OWNER, email: 'o@t.com' }
    useCloudSync()
    await drain()

    expect(ElMessageBox.confirm).toHaveBeenCalled()
    const messages = ElMessageBox.confirm.mock.calls.map((c) => c[0])
    expect(messages.some((m) => String(m).includes('云端比本地新'))).toBe(true)
    expect(svc.pushTree).not.toHaveBeenCalled()
  })
})

/**
 * 整树被云端覆盖时必须清空本机审合清单。
 *
 * 不变量：`accepted` ⟺ 那份内容已经在正式版里。
 * 若「已接受、待同步」的内容被一次拉取 / 合并覆盖掉，包 id 却还留在本机，
 * 下一次同步就会把包标成 accepted —— 正式版里根本没有那些内容。
 */
describe('整树覆盖 · 本机审合清单作废', () => {
  it('拉取云端覆盖本机后，两份清单一起清空', async () => {
    const list = useTreeListStore()
    const treeStore = useTreeStore()
    const auth = useAuthStore()
    auth.user = { id: OWNER, email: 'o@t.com' }
    const id = list.createTree('我的谱', { ownerUserId: OWNER })
    seedTree(id)
    list.switchTree(id)
    treeStore.loadTree(id)

    addAcceptedSubmissions(id, ['sub-accepted'])
    addRejectedSubmissions(id, [{ id: 'sub-rejected', note: '重复' }])

    svc.getCloudUpdatedAt.mockResolvedValue(CLOUD_TS)
    svc.getLocalCloudTs.mockReturnValue(LOCAL_TS)

    const sync = useCloudSync()
    await drain()
    vi.clearAllMocks()

    await sync.applyCloudData(id, {
      members: MEMBERS,
      relationships: [],
      titleAliases: {},
      updatedAt: CLOUD_TS,
      contentHash: 'hash-cloud',
    })

    expect(getAcceptedSubmissions(id)).toEqual([])
    expect(getRejectedSubmissions(id)).toEqual([])
  })
})
