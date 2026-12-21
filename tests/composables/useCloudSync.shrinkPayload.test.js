import { ElMessageBox } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

/**
 * 破坏性收缩必须按「即将推送的那棵树」计数。
 * 登录同步会推非激活树：若误用当前打开的 treeStore，
 * 会把别的树的人数拿来比，该拦的放行、不该拦的误拦。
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
  localDataSummary: vi.fn((treeId) => {
    const raw = localStorage.getItem(`zu_pu_tree_${treeId}`)
    if (!raw) return { members: 0, relationships: 0 }
    const fd = JSON.parse(raw)
    return {
      members: Array.isArray(fd?.members) ? fd.members.length : 0,
      relationships: Array.isArray(fd?.relationships) ? fd.relationships.length : 0,
    }
  }),
  pushSnapshot: vi.fn(),
}))

import { useCloudSync } from '../../src/composables/useCloudSync.js'
import { useAuthStore } from '../../src/stores/authStore.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const OWNER = '11111111-1111-1111-1111-111111111111'
const TREE_A = 'tree-active-a'
const TREE_B = 'tree-other-b'
const CLOUD_TS = '2026-12-20T12:00:00.000000+00:00'

function members(n, prefix) {
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `${prefix}${i + 1}` }))
}

function seedTree(id, list) {
  localStorage.setItem(
    `zu_pu_tree_${id}`,
    JSON.stringify({ members: list, relationships: [], titleAliases: {} }),
  )
}

async function drain() {
  for (let i = 0; i < 40; i++) {
    await nextTick()
    await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
  }
}

function setupTwoOwnedTrees({ activeMembers, otherMembers }) {
  setActivePinia(createPinia())
  const list = useTreeListStore()
  list.addTreeIfAbsent(TREE_A, '树上的谱', '2026-12-01T00:00:00.000Z', {
    myRole: 'owner',
    ownerUserId: OWNER,
  })
  list.addTreeIfAbsent(TREE_B, '另一棵谱', '2026-12-01T00:00:00.000Z', {
    myRole: 'owner',
    ownerUserId: OWNER,
  })
  list.activeTreeId = TREE_A
  seedTree(TREE_A, activeMembers)
  seedTree(TREE_B, otherMembers)
  useTreeStore().loadTree(TREE_A)
  const auth = useAuthStore()
  auth.user = { id: OWNER, email: 'o@t.com' }
  useCloudSync()
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  svc.pushTree.mockResolvedValue({ updatedAt: CLOUD_TS })
  svc.getCloudUpdatedAt.mockResolvedValue(CLOUD_TS)
  svc.getLocalCloudTs.mockReturnValue(null)
  svc.fetchCloudTrees.mockResolvedValue([
    {
      id: TREE_A,
      user_id: OWNER,
      name: '树上的谱',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: CLOUD_TS,
      date_calendar: 'solar',
      marriage_policy: 'multi',
      my_role: 'owner',
    },
    {
      id: TREE_B,
      user_id: OWNER,
      name: '另一棵谱',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: CLOUD_TS,
      date_calendar: 'solar',
      marriage_policy: 'multi',
      my_role: 'owner',
    },
  ])
})

afterEach(async () => {
  await drain()
})

describe('收缩检查 · 按待推送 payload 计数', () => {
  it('推非激活树时，用该树自己的人数对比云端，而不是当前打开的树', async () => {
    // 屏幕上是满员的 A；真正要推的 B 只剩 1 人，云端 B 有 20 人 → 必须拦
    svc.getCloudCounts.mockImplementation(async (id) => (
      id === TREE_B
        ? { members: 20, relationships: 0 }
        : { members: 20, relationships: 0 }
    ))

    const shrinkMessages = []
    ElMessageBox.confirm.mockImplementation((message, title) => {
      if (title === '云端与本地不一致') return Promise.reject('cancel') // 保留本地 → 尝试 push
      if (title === '这次同步会删除云端数据') {
        shrinkMessages.push(String(message))
        return Promise.reject('cancel') // 先不删
      }
      return Promise.resolve('confirm')
    })

    // A 已对齐，避免登录同步先推 A 干扰断言
    svc.getLocalCloudTs.mockImplementation((id) => (id === TREE_A ? CLOUD_TS : null))

    setupTwoOwnedTrees({
      activeMembers: members(20, 'A'),
      otherMembers: members(1, 'B'),
    })
    await drain()

    expect(shrinkMessages.some(m => m.includes('本地 1 人'))).toBe(true)
    expect(svc.pushTree.mock.calls.map(c => c[0])).not.toContain(TREE_B)
  })

  it('当前打开的树是空的时，不得误拦另一棵人数完整的树', async () => {
    svc.getCloudCounts.mockResolvedValue({ members: 20, relationships: 0 })
    // A 已对齐，登录同步不会去推它；只处理从未同步的 B
    svc.getLocalCloudTs.mockImplementation((id) => (id === TREE_A ? CLOUD_TS : null))

    const shrinkTitles = []
    ElMessageBox.confirm.mockImplementation((message, title) => {
      if (title === '云端与本地不一致') return Promise.reject('cancel')
      if (title === '这次同步会删除云端数据') {
        shrinkTitles.push(title)
        return Promise.reject('cancel')
      }
      return Promise.resolve('confirm')
    })

    setupTwoOwnedTrees({
      activeMembers: [],
      otherMembers: members(20, 'B'),
    })
    await drain()

    expect(shrinkTitles).toEqual([])
    expect(svc.pushTree.mock.calls.map(c => c[0])).toContain(TREE_B)
  })
})
