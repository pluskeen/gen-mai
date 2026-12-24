import { ElMessageBox } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

/**
 * 左上角「同步」遇到「本机已处理、尚未同步」的提交时：
 *   · 先说清楚现状（哪棵树、几条、接受/拒绝各几条）
 *   · 「继续同步」= 连同决定一起上云
 *   · 「去抽屉单独同步」= 切到那棵树并打开合并抽屉，不推云端
 *   · 关掉 = 什么都不做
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
  localDataSummary: vi.fn(() => ({ members: 1, relationships: 0 })),
  pushSnapshot: vi.fn(),
}))

import { useCloudSync } from '../../src/composables/useCloudSync.js'
import { addAcceptedSubmissions, addRejectedSubmissions } from '../../src/services/localReviewDecisions.js'
import { useAuthStore } from '../../src/stores/authStore.js'
import { useChangeReviewStore } from '../../src/stores/changeReviewStore.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const OWNER = '11111111-1111-1111-1111-111111111111'
const TREE_A = 'tree-active-a'
const TREE_B = 'tree-other-b'
const CLOUD_TS = '2026-12-20T12:00:00.000000+00:00'
const NEXT_TS = '2026-12-20T12:05:00.000000+00:00'

function seedTree(id) {
  localStorage.setItem(
    `zu_pu_tree_${id}`,
    JSON.stringify({ members: [{ id: 1, name: '甲' }], relationships: [], titleAliases: {} }),
  )
}

async function drain() {
  for (let i = 0; i < 40; i++) {
    await nextTick()
    await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
  }
}

function setup() {
  setActivePinia(createPinia())
  const list = useTreeListStore()
  for (const [id, name] of [[TREE_A, '树上的谱'], [TREE_B, '另一棵谱']]) {
    list.addTreeIfAbsent(id, name, '2026-12-01T00:00:00.000Z', {
      myRole: 'owner',
      ownerUserId: OWNER,
    })
    seedTree(id)
  }
  list.activeTreeId = TREE_A
  useTreeStore().loadTree(TREE_A)
  const auth = useAuthStore()
  auth.user = { id: OWNER, email: 'o@t.com' }
  const sync = useCloudSync()
  return { auth, list, sync }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  svc.pushTree.mockResolvedValue({ updatedAt: NEXT_TS })
  svc.getCloudCounts.mockResolvedValue({ members: 1, relationships: 0 })
  svc.getCloudUpdatedAt.mockResolvedValue(CLOUD_TS)
  // 两棵树都已对齐：登录同步不会抢先推送
  svc.getLocalCloudTs.mockReturnValue(CLOUD_TS)
  svc.fetchCloudTrees.mockResolvedValue([TREE_A, TREE_B].map(id => ({
    id,
    user_id: OWNER,
    name: id === TREE_A ? '树上的谱' : '另一棵谱',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: CLOUD_TS,
    date_calendar: 'solar',
    marriage_policy: 'multi',
    my_role: 'owner',
  })))
  ElMessageBox.confirm.mockRejectedValue('close')
})

afterEach(async () => {
  await drain()
  await new Promise((r) => setTimeout(r, 600))
})

describe('左上角同步 · 本机已处理未同步', () => {
  it('先弹框列出族谱与条数，点「继续同步」把它们一起上云', async () => {
    const { sync } = setup()
    await drain()
    vi.clearAllMocks()
    svc.pushTree.mockResolvedValue({ updatedAt: NEXT_TS })

    addAcceptedSubmissions(TREE_B, ['sub-1'])
    addRejectedSubmissions(TREE_B, [{ id: 'sub-2', note: '重复' }])

    ElMessageBox.confirm.mockResolvedValue('confirm')
    await sync.handleManualSync()

    const call = ElMessageBox.confirm.mock.calls.find(c => c[1] === '有尚未同步的提交')
    expect(call).toBeTruthy()
    expect(call[0]).toContain('另一棵谱')
    expect(call[0]).toContain('2 个提交')
    expect(call[0]).toContain('1 个已接受')
    expect(call[0]).toContain('1 个已拒绝')

    const pushed = svc.pushTree.mock.calls.find(c => c[0] === TREE_B)
    expect(pushed?.[4]).toMatchObject({
      resolvingSubmissionIds: ['sub-1'],
      rejectingSubmissions: [{ id: 'sub-2', note: '重复' }],
    })
  })

  it('点「去抽屉单独同步」会切到那棵树再开抽屉，不推云端', async () => {
    const { sync, list } = setup()
    await drain()
    vi.clearAllMocks()
    svc.pushTree.mockResolvedValue({ updatedAt: NEXT_TS })

    addAcceptedSubmissions(TREE_B, ['sub-1'])

    // cancel = 用户点了第二个按钮（去抽屉）
    ElMessageBox.confirm.mockImplementation((message, title) => (
      title === '有尚未同步的提交' ? Promise.reject('cancel') : Promise.reject('close')
    ))
    await sync.handleManualSync()

    // 必须切树：抽屉里的接受 / 同步读写的是画布内存（只装得下激活树），
    // 停在原树上会把 TREE_A 的内容推到 TREE_B 名下。
    expect(list.activeTreeId).toBe(TREE_B)
    const review = useChangeReviewStore()
    expect(review.visible).toBe(true)
    expect(review.treeId).toBe(TREE_B)
    expect(svc.pushTree).not.toHaveBeenCalled()
  })

  it('关掉弹窗什么都不做，本机清单原样保留', async () => {
    const { sync } = setup()
    await drain()
    vi.clearAllMocks()
    svc.pushTree.mockResolvedValue({ updatedAt: NEXT_TS })

    addAcceptedSubmissions(TREE_B, ['sub-1'])
    ElMessageBox.confirm.mockRejectedValue('close')
    await sync.handleManualSync()

    expect(svc.pushTree).not.toHaveBeenCalled()
    expect(JSON.parse(localStorage.getItem(`zu_pu_accepted_subs_${TREE_B}`))).toEqual(['sub-1'])
  })
})
