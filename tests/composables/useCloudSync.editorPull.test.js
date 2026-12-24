import { ElMessage, ElMessageBox } from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

/**
 * 协作者顶栏同步 / 切树拉取必须与状态条同一口径（§6.5）：
 *   无未交改动 → 覆盖本机并换基线
 *   有未交改动 → 不得覆盖，提示走状态条合并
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
import { getSubmittedBase, saveSubmittedBase } from '../../src/services/changeBase.js'
import { useAuthStore } from '../../src/stores/authStore.js'
import { useChangeReviewStore } from '../../src/stores/changeReviewStore.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const EDITOR = '22222222-2222-2222-2222-222222222222'
const TREE_ID = 'tree-editor-1'
const OLD_TS = '2026-12-20T10:00:00.000000+00:00'
const NEW_TS = '2026-12-20T11:00:00.000000+00:00'
const OLD_HASH = 'hash-old'
const NEW_HASH = 'hash-new'

const BASE_MEMBERS = [{ id: 1, name: '甲' }]
const CLOUD_MEMBERS = [{ id: 1, name: '甲' }, { id: 2, name: '乙' }]

function seedLocal(members) {
  localStorage.setItem(
    `zu_pu_tree_${TREE_ID}`,
    JSON.stringify({ members, relationships: [], titleAliases: {} }),
  )
}

function seedBase(members) {
  saveSubmittedBase(TREE_ID, {
    cloudUpdatedAt: OLD_TS,
    cloudHash: OLD_HASH,
    members,
    relationships: [],
    titleAliases: {},
  })
}

async function drain() {
  for (let i = 0; i < 20; i++) {
    await nextTick()
    await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
  }
}

function setupEditorTree() {
  setActivePinia(createPinia())
  const auth = useAuthStore()
  auth.user = { id: EDITOR, email: 'e@t.com' }
  const list = useTreeListStore()
  list.addTreeIfAbsent(TREE_ID, '协作树', '2026-12-01T00:00:00.000Z', {
    myRole: 'editor',
    ownerUserId: 'owner-1',
  })
  list.activeTreeId = TREE_ID
  const tree = useTreeStore()
  tree.loadTree(TREE_ID)
  const sync = useCloudSync()
  return { auth, list, tree, sync }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  svc.fetchCloudTrees.mockResolvedValue([{
    id: TREE_ID,
    name: '协作树',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: NEW_TS,
    date_calendar: 'solar',
    marriage_policy: 'multi',
    my_role: 'editor',
    // 真实列名是 trees.user_id（fetchCloudTrees 的 listCols）；写成 owner_user_id 会拿到 undefined
    user_id: 'owner-1',
  }])
  svc.getCloudUpdatedAt.mockResolvedValue(NEW_TS)
  svc.getLocalCloudTs.mockReturnValue(OLD_TS)
  svc.pullTree.mockResolvedValue({
    name: '协作树',
    members: CLOUD_MEMBERS,
    relationships: [],
    titleAliases: {},
    dateCalendar: 'solar',
    marriagePolicy: 'multi',
    updatedAt: NEW_TS,
    contentHash: NEW_HASH,
  })
  ElMessageBox.confirm.mockResolvedValue('confirm')
})

afterEach(async () => {
  await drain()
})

describe('协作者拉取 · 基线与未交改动', () => {
  it('无未交改动时拉取云端并换基线', async () => {
    seedLocal(BASE_MEMBERS)
    seedBase(BASE_MEMBERS)
    const { sync } = setupEditorTree()
    await drain()

    await sync.handleManualSync()
    await drain()

    expect(svc.pullTree).toHaveBeenCalledWith(TREE_ID)
    const base = getSubmittedBase(TREE_ID)
    expect(base.cloudUpdatedAt).toBe(NEW_TS)
    expect(base.cloudHash).toBe(NEW_HASH)
    expect(base.members.map(m => m.id)).toEqual([1, 2])
    expect(useChangeReviewStore().cloudAlignSeq).toBeGreaterThan(0)
  })

  it('有未交改动时拒绝覆盖，也不换基线', async () => {
    const dirty = [{ id: 1, name: '甲改' }]
    seedLocal(dirty)
    seedBase(BASE_MEMBERS)
    const { sync } = setupEditorTree()
    await drain()

    await sync.handleManualSync()
    await drain()

    expect(svc.pullTree).not.toHaveBeenCalled()
    expect(ElMessage.warning).toHaveBeenCalledWith('有未交改动，请点顶部状态条先合并')
    const base = getSubmittedBase(TREE_ID)
    expect(base.cloudUpdatedAt).toBe(OLD_TS)
    expect(base.members[0].name).toBe('甲')
    const local = JSON.parse(localStorage.getItem(`zu_pu_tree_${TREE_ID}`))
    expect(local.members[0].name).toBe('甲改')
  })
})
