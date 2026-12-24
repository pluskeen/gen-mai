import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

/**
 * owner 审合链路（本机优先模型）：
 *
 *   接受 = 只写本机（服务端仍是 pending）
 *   拒绝 = 只记本机（服务端仍是 pending，可撤回）
 *   同步 = push_tree 在一个事务里「写正式版 + 把两份清单分别标成 accepted / rejected」
 *
 * 关键回归点：
 *   1. 接受/拒绝都不发任何网络写请求 —— 不会出现「包已结案、内容没上云」
 *   2. 同步要把本机两份清单一起传给服务端
 *   3. 同步失败 → 本机内容与清单都保留，可重试
 *   4. 依赖闭包：接受删除成员时连带关系删除，避免 GT001
 *   5. 服务端已结案的包从本机清单剔除，不会把过期 id 传去同步
 *   6. 没有闸门：还有未合并的包也允许同步
 */

const svc = vi.hoisted(() => ({
  getLocalCloudTs: vi.fn(),
  getCloudCounts: vi.fn(),
}))

const api = vi.hoisted(() => ({
  listChanges: vi.fn(),
}))

const msg = vi.hoisted(() => ({ warning: vi.fn(), success: vi.fn(), info: vi.fn(), error: vi.fn() }))

vi.mock('../../src/services/syncService.js', () => svc)
vi.mock('../../src/services/changeSubmit.js', async () => {
  const actual = await vi.importActual('../../src/services/changeSubmit.js')
  return { ...actual, ...api }
})
vi.mock('element-plus', () => ({
  ElMessage: msg,
  ElMessageBox: { confirm: vi.fn() },
}))

import { useChangeReview } from '../../src/composables/useChangeReview.js'
import {
  addAcceptedSubmissions,
  getAcceptedSubmissions,
  getRejectedSubmissions,
} from '../../src/services/localReviewDecisions.js'
import { ChangeSubmitError } from '../../src/services/changeSubmit.js'
import { useChangeReviewStore } from '../../src/stores/changeReviewStore.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const TREE_ID = 'tree-1'
const CLOUD_TS = '2026-12-15T06:47:31.123456+00:00'
const NEW_TS = '2026-12-15T07:00:00.654321+00:00'

function seedTree(members = [], relationships = []) {
  localStorage.setItem(
    `zu_pu_tree_${TREE_ID}`,
    JSON.stringify({ members, relationships, titleAliases: {} }),
  )
}

function setup({ localTs = CLOUD_TS } = {}) {
  setActivePinia(createPinia())
  // 族谱列表里要有这棵树：放弃本机改动会拒绝把「已不在列表里」的数据写回去
  const list = useTreeListStore()
  list.addTreeIfAbsent(TREE_ID, '测试族谱', CLOUD_TS)
  list.switchTree(TREE_ID)
  const tree = useTreeStore()
  tree.loadTree(TREE_ID)
  svc.getLocalCloudTs.mockReturnValue(localTs)
  return { tree, review: useChangeReview(TREE_ID) }
}

const ITEM_ADD = {
  id: 'i1',
  kind: 'member_add',
  targetMemberId: 9,
  targetRelationId: null,
  before: {},
  after: { id: 9, name: '新人', gender: 'female' },
}

const OPEN_SUB = {
  id: 's1',
  authorId: 'editor-1',
  basedOnUpdatedAt: CLOUD_TS,
  status: 'pending',
  createdAt: '2026-12-16T10:00:00.000Z',
  resolvedAt: null,
  total: 1,
  items: [ITEM_ADD],
}

/** 有状态的列表 mock：服务端结案后能把包改成 accepted */
let currentGroups = []

function setGroups(groups) {
  currentGroups = groups
  api.listChanges.mockImplementation(async ({ treeId }) => ({
    role: 'owner',
    updatedAt: CLOUD_TS,
    groups: treeId === TREE_ID ? currentGroups : [],
  }))
}

function mockOwnerGroups(submissions, { authorId = 'editor-1', authorName = '李明' } = {}) {
  setGroups([{ authorId, authorName, authorActive: true, submissions }])
}

/** 模拟服务端在同步事务里结案 */
function emulatePublished(submissionIds, resolvedAt = CLOUD_TS) {
  for (const g of currentGroups) {
    for (const s of g.submissions) {
      if (!submissionIds.includes(s.id)) continue
      s.status = 'accepted'
      s.resolvedAt = resolvedAt
    }
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mockOwnerGroups([structuredClone(OPEN_SUB)])
})

describe('useChangeReview · 接受 = 只写本机', () => {
  it('写本地并记入待同步清单，不发任何服务端写请求', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(true)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
    // 服务端状态不动：接受 / 拒绝都不发写请求，只落本机
    // 本机清单记下这个包
    expect(getAcceptedSubmissions(TREE_ID)).toEqual(['s1'])
    expect(review.hasPendingAccepted.value).toBe(true)
    expect(review.pendingAcceptedCount.value).toBe(1)
  })

  it('本机落后于云端时拒绝写入（防止整树回退）', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup({ localTs: '2026-12-14T00:00:00.000000+00:00' })

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toContain('落后')
    expect(tree.members.map(m => m.id)).toEqual([1])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual([])
  })

  it('接受前预检破坏性收缩：写入后比云端少太多 → 不写本机、不记清单', async () => {
    // 本机只有 1 人，云端已有 40 人（换设备 / 清缓存后本机是残缺数据）
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    svc.getCloudCounts.mockResolvedValue({ members: 40, relationships: 39 })

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toContain('差异过大')
    expect(tree.members.map(m => m.id)).toEqual([1])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual([])
  })

  it('接受前预检：小幅减少放行（正常删改不被误伤）', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    svc.getCloudCounts.mockResolvedValue({ members: 3, relationships: 2 })

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(true)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
  })

  it('接受前预检：读不到云端计数时不拦（交给 RPC 乐观锁兜底）', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    svc.getCloudCounts.mockRejectedValue(new Error('network'))

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(true)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
  })

  it('画布装的不是这棵树时拒绝写入（否则内容会写进别的树）', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    // 抽屉停在 TREE_ID，但内存里是另一棵树
    tree.loadTree('another-tree')

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toContain('切换')
    expect(getAcceptedSubmissions(TREE_ID)).toEqual([])
  })

  it('画布装的不是这棵树时拒绝同步（避免把 A 的内容推到 B 名下）', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    addAcceptedSubmissions(TREE_ID, ['s1'])
    tree.loadTree('another-tree')

    const sync = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })
    const result = await review.syncPending(sync)

    expect(result.ok).toBe(false)
    expect(sync).not.toHaveBeenCalled()
    expect(getAcceptedSubmissions(TREE_ID)).toEqual(['s1'])
  })

  it('依赖闭包：接受删除成员时连带关系删除', async () => {
    seedTree(
      [{ id: 1, name: '甲' }, { id: 2, name: '乙' }],
      [{ id: 10, memberId: 1, relatedId: 2, relationType: 'child', attrs: {} }],
    )
    const { tree, review } = setup()

    const result = await review.applySelection({
      submissionId: 's1',
      items: [{
        id: 'i1',
        kind: 'member_delete',
        targetMemberId: 1,
        targetRelationId: null,
        before: { name: '甲' },
        after: {},
      }],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(true)
    expect(tree.members.map(m => m.id)).toEqual([2])
    expect(tree.relationships).toEqual([])
    expect(result.implied).toHaveLength(1)
  })

  it('before 与正式版不一致 → 冲突，不写入', async () => {
    seedTree([{ id: 1, name: '已改名' }])
    const { tree, review } = setup()

    const result = await review.applySelection({
      submissionId: 's1',
      items: [{
        id: 'i1',
        kind: 'member_update',
        targetMemberId: 1,
        targetRelationId: null,
        before: { name: '甲' },
        after: { name: '乙' },
      }],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(false)
    expect(result.conflicts).toHaveLength(1)
    expect(tree.members[0].name).toBe('已改名')
  })

  it('数据校验报错时整批不写入', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
      validate: () => ({ errors: [{ message: '关系悬空' }] }),
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toContain('关系悬空')
    expect(tree.members.map(m => m.id)).toEqual([1])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual([])
  })

  it('接受后的图若姓名为空 → 校验拦住，不写入', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const { validateFamilyData } = await import('../../src/utils/validators/index.js')

    const result = await review.applySelection({
      submissionId: 's1',
      items: [{
        ...ITEM_ADD,
        after: { id: 9, name: '', gender: 'female' },
      }],
      selectedIds: ['i1'],
      validate: (graph) => validateFamilyData(graph.members, graph.relationships),
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toContain('姓名为空')
    expect(tree.members.map(m => m.id)).toEqual([1])
  })

  it('已合并待同步的包不能重复接受', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    const again = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(again.ok).toBe(false)
    expect(again.reason).toContain('等待同步')
  })
})

describe('useChangeReview · 同步', () => {
  it('同步时把本机已接受 / 已拒绝的包一起传给服务端，成功后清空清单', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const other = {
      ...OPEN_SUB,
      id: 's2',
      authorId: 'editor-2',
      createdAt: '2026-12-16T11:00:00.000Z',
      items: [{ ...ITEM_ADD, id: 'i2', targetMemberId: 10, after: { id: 10, name: '另一人', gender: 'male' } }],
    }
    setGroups([
      { authorId: 'editor-1', authorName: '李明', authorActive: true, submissions: [structuredClone(OPEN_SUB)] },
      { authorId: 'editor-2', authorName: '王芳', authorActive: true, submissions: [structuredClone(other)] },
    ])
    const { review } = setup()
    const sync = vi.fn().mockImplementation(async (_id, options) => {
      emulatePublished(options.resolvingSubmissionIds ?? [], NEW_TS)
      return { updatedAt: NEW_TS }
    })

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(getAcceptedSubmissions(TREE_ID)).toEqual(['s1'])
    await review.rejectAll({ submissionId: 's2', note: '不合适' })

    const result = await review.syncPending(sync)

    expect(result.ok).toBe(true)
    expect(result.acceptedCount).toBe(1)
    expect(sync).toHaveBeenCalledWith(TREE_ID, {
      resolvingSubmissionIds: ['s1'],
      rejectingSubmissions: [{ id: 's2', note: '不合适' }],
    })
    // 服务端结案后本机两份清单都清空
    expect(getAcceptedSubmissions(TREE_ID)).toEqual([])
    expect(getRejectedSubmissions(TREE_ID)).toEqual([])
    expect(review.hasPendingAccepted.value).toBe(false)
  })

  it('本机未对齐云端时禁止同步', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup({ localTs: '2026-12-14T00:00:00.000000+00:00' })
    const sync = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })

    const result = await review.syncPending(sync)
    expect(result.ok).toBe(false)
    expect(sync).not.toHaveBeenCalled()
  })

  it('没有本机处理结果时直接返回', async () => {
    seedTree()
    const { review } = setup()
    const result = await review.syncPending(vi.fn())
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('没有待同步的变更')
  })

  it('没有闸门：还有未合并的包也允许同步', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const other = {
      ...OPEN_SUB,
      id: 's2',
      createdAt: '2026-12-16T11:00:00.000Z',
      items: [{
        ...ITEM_ADD,
        id: 'i2',
        targetMemberId: 10,
        after: { id: 10, name: '另一人', gender: 'male' },
      }],
    }
    setGroups([
      { authorId: 'editor-1', authorName: 'alice@example.com', authorActive: true, submissions: [structuredClone(OPEN_SUB)] },
      { authorId: 'editor-2', authorName: 'bob@example.com', authorActive: true, submissions: [other] },
    ])
    const { review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })

    await review.refresh()
    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    // 仍有别的作者的开放包没处理 —— 不拦同步

    const result = await review.syncPending(publish)
    expect(result.ok).toBe(true)
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('同步被取消 → 本机内容与清单都保留，可重试', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const publish = vi.fn().mockResolvedValue(null)

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    const result = await review.syncPending(publish)

    expect(result.ok).toBe(false)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual(['s1'])
    expect(review.hasPendingAccepted.value).toBe(true)
  })

  it('同步抛错 → 清单保留，仍是待同步', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const publish = vi.fn().mockRejectedValue(new Error('GM409'))

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    const result = await review.syncPending(publish)

    expect(result.ok).toBe(false)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual(['s1'])
  })
})

describe('useChangeReview · 拒绝', () => {
  it('整包拒绝只记本机，不发网络请求', async () => {
    seedTree()
    const { review } = setup()
    const result = await review.rejectAll({ submissionId: 's1', note: '不合适' })
    expect(result.ok).toBe(true)
    expect(getRejectedSubmissions(TREE_ID)).toEqual([{ id: 's1', note: '不合适' }])
    expect(review.hasPendingRejected.value).toBe(true)
  })

  it('撤回本机拒绝后回到待合并', async () => {
    seedTree()
    const { review } = setup()
    await review.rejectAll({ submissionId: 's1', note: '不合适' })
    expect(review.isLocalRejected({ id: 's1', status: 'pending' })).toBe(true)

    review.undoReject('s1')

    expect(getRejectedSubmissions(TREE_ID)).toEqual([])
    expect(review.isLocalRejected({ id: 's1', status: 'pending' })).toBe(false)
  })
})

describe('useChangeReview · 本机清单维护', () => {
  it('服务端已结案的包会从本机清单剔除', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(getAcceptedSubmissions(TREE_ID)).toEqual(['s1'])

    // 另一台设备先同步了：服务端已 accepted
    emulatePublished(['s1'], NEW_TS)
    await review.refresh()

    expect(getAcceptedSubmissions(TREE_ID)).toEqual([])
    expect(review.hasPendingAccepted.value).toBe(false)
  })

  it('放弃本机改动：还原为云端正式版并清空清单', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(tree.members.map(m => m.id)).toEqual([1, 9])

    const result = await review.discardLocalResolved(async () => ({
      members: [{ id: 1, name: '甲' }],
      relationships: [],
      titleAliases: {},
    }))

    expect(result.ok).toBe(true)
    expect(tree.members.map(m => m.id)).toEqual([1])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual([])
  })

  it('整树被云端覆盖后清空本机清单，抽屉立即重读（不再拿过期 id 去同步）', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(review.hasPendingAccepted.value).toBe(true)

    // 模拟 useCloudSync.persistPulledTree：清清单 + 通知
    localStorage.removeItem(`zu_pu_accepted_subs_${TREE_ID}`)
    useChangeReviewStore().noteLocalDecisionsChanged()
    await nextTick()

    expect(review.hasPendingAccepted.value).toBe(false)
    expect(review.hasLocalResolved.value).toBe(false)
  })

  it('放弃时拉不到云端：本机内容与清单都不动', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(tree.members.map(m => m.id)).toEqual([1, 9])

    const result = await review.discardLocalResolved(async () => {
      throw new Error('网络错误')
    })

    expect(result.ok).toBe(false)
    // 先拉后清：失败时树与清单都保留，用户可重试或改为同步
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual(['s1'])
    expect(review.hasPendingAccepted.value).toBe(true)
  })
})

describe('useChangeReview · 同作者时间正序', () => {
  const LATER_ITEM = {
    ...ITEM_ADD,
    id: 'i2',
    targetMemberId: 10,
    after: { id: 10, name: '更晚', gender: 'male' },
  }
  const LATER_SUB = {
    ...OPEN_SUB,
    id: 's2',
    createdAt: '2026-12-16T12:00:00.000Z',
    items: [LATER_ITEM],
  }

  it('写入本地时跳过更早开放包 → 拒绝', async () => {
    seedTree([{ id: 1, name: '甲' }])
    mockOwnerGroups([structuredClone(OPEN_SUB), structuredClone(LATER_SUB)])
    const { tree, review } = setup()

    const result = await review.applySelection({
      submissionId: 's2',
      items: [LATER_ITEM],
      selectedIds: ['i2'],
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toContain('更早的提交')
    expect(tree.members.map(m => m.id)).toEqual([1])
  })

  it('整包拒绝时跳过更早开放包 → 拒绝', async () => {
    seedTree()
    mockOwnerGroups([structuredClone(OPEN_SUB), structuredClone(LATER_SUB)])
    const { review } = setup()

    const result = await review.rejectAll({ submissionId: 's2', note: '跳号' })
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('更早的提交')
    expect(getRejectedSubmissions(TREE_ID)).toEqual([])
  })

  it('最早一笔可写入；不同作者互不影响', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const other = {
      ...LATER_SUB,
      id: 's-other',
      authorId: 'editor-2',
      createdAt: '2026-12-16T09:00:00.000Z',
    }
    setGroups([
      { authorId: 'editor-1', authorName: '李明', authorActive: true, submissions: [structuredClone(OPEN_SUB), structuredClone(LATER_SUB)] },
      { authorId: 'editor-2', authorName: '王芳', authorActive: true, submissions: [other] },
    ])
    const { review } = setup()

    const first = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })
    expect(first.ok).toBe(true)

    const cross = await review.applySelection({
      submissionId: 's-other',
      items: [LATER_ITEM],
      selectedIds: ['i2'],
    })
    expect(cross.ok).toBe(true)
  })
})

describe('useChangeReview · 多实例与切树', () => {
  it('换树后清空列表与本机清单视图', async () => {
    seedTree([{ id: 1, name: '甲' }])
    setActivePinia(createPinia())
    const tree = useTreeStore()
    tree.loadTree(TREE_ID)
    svc.getLocalCloudTs.mockReturnValue(CLOUD_TS)
    mockOwnerGroups([structuredClone(OPEN_SUB)])

    const treeIdRef = ref(TREE_ID)
    const reviewSwitch = useChangeReview(treeIdRef)
    await reviewSwitch.refresh()
    await reviewSwitch.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(reviewSwitch.hasPendingAccepted.value).toBe(true)

    treeIdRef.value = 'tree-2'
    expect(reviewSwitch.hasPendingAccepted.value).toBe(false)
    expect(reviewSwitch.groups.value).toEqual([])
  })
})

describe('useChangeReview · 对齐判定', () => {
  it('本机时间戳等于云端 updated_at 才算对齐', async () => {
    seedTree()
    const { review } = setup()
    await review.refresh()
    review.updatedAt.value = CLOUD_TS
    expect(review.isAligned()).toBe(true)

    svc.getLocalCloudTs.mockReturnValue('2026-12-14T00:00:00.000000+00:00')
    expect(review.isAligned()).toBe(false)
  })
})

/**
 * tree-changes 按角色返回两种形状，refresh 都必须认：
 *   owner  → { groups: [...] }
 *   editor → { submissions: [...] }
 */
describe('useChangeReview · editor 视角的「我的提交」', () => {
  const SUB = {
    id: 's1',
    authorId: 'editor-1',
    basedOnUpdatedAt: CLOUD_TS,
    status: 'pending',
    createdAt: CLOUD_TS,
    resolvedAt: null,
    total: 1,
    items: [ITEM_ADD],
  }

  it('editor 响应里的 submissions 被规整成一组', async () => {
    seedTree([{ id: 1, name: '甲' }])
    api.listChanges.mockResolvedValue({
      role: 'editor',
      updatedAt: CLOUD_TS,
      submissions: [SUB],
    })
    const { review } = setup()

    await review.refresh()

    expect(review.groups.value).toHaveLength(1)
    expect(review.groups.value[0].submissions).toEqual([SUB])
    expect(review.canReview.value).toBe(false)
  })

  it('editor 没有提交时是空列表（不是一组空 submissions）', async () => {
    seedTree()
    api.listChanges.mockResolvedValue({ role: 'editor', updatedAt: CLOUD_TS, submissions: [] })
    const { review } = setup()

    await review.refresh()

    expect(review.groups.value).toEqual([])
  })

  it('owner 组内提交按时间正序排列', async () => {
    seedTree()
    const later = { ...SUB, id: 's2', createdAt: '2026-12-16T12:00:00.000Z' }
    const earlier = { ...SUB, id: 's1', createdAt: '2026-12-16T10:00:00.000Z' }
    api.listChanges.mockResolvedValue({
      role: 'owner',
      updatedAt: CLOUD_TS,
      groups: [{
        authorId: 'editor-1',
        authorName: '李明',
        submissions: [later, earlier],
      }],
    })
    const { review } = setup()
    await review.refresh()
    expect(review.groups.value[0].submissions.map(s => s.id)).toEqual(['s1', 's2'])
  })

  it('owner 响应仍按 groups 分组，并且可以审合', async () => {
    seedTree()
    api.listChanges.mockResolvedValue({
      role: 'owner',
      updatedAt: CLOUD_TS,
      groups: [{ authorId: 'editor-1', authorName: '李明', submissions: [SUB] }],
    })
    const { review } = setup()

    await review.refresh()

    expect(review.groups.value[0].authorName).toBe('李明')
    expect(review.canReview.value).toBe(true)
  })

  /** 已离开的编辑者：历史包保留，但要在组头标注，避免误以为仍在协作 */
  it('透传 authorActive=false，供组头标注「已离开」', async () => {
    seedTree()
    api.listChanges.mockResolvedValue({
      role: 'owner',
      updatedAt: CLOUD_TS,
      groups: [{ authorId: 'editor-1', authorName: '李明', authorActive: false, submissions: [SUB] }],
    })
    const { review } = setup()

    await review.refresh()

    expect(review.groups.value[0].authorActive).toBe(false)
  })

  it('在协作中的编辑者 authorActive=true', async () => {
    seedTree()
    api.listChanges.mockResolvedValue({
      role: 'owner',
      updatedAt: CLOUD_TS,
      groups: [{ authorId: 'editor-1', authorName: '李明', authorActive: true, submissions: [SUB] }],
    })
    const { review } = setup()

    await review.refresh()

    expect(review.groups.value[0].authorActive).toBe(true)
  })

  it('owner 的空 groups 不显示（没有提交就没有组头）', async () => {
    seedTree()
    api.listChanges.mockResolvedValue({
      role: 'owner',
      updatedAt: CLOUD_TS,
      groups: [{ authorId: 'editor-1', authorName: '李明', submissions: [] }],
    })
    const { review } = setup()

    await review.refresh()

    expect(review.groups.value).toEqual([])
  })

  it('响应形状异常时不抛错，落到空列表', async () => {
    seedTree()
    api.listChanges.mockResolvedValue({ role: 'owner', updatedAt: CLOUD_TS })
    const { review } = setup()

    await review.refresh()

    expect(review.groups.value).toEqual([])
  })

  it('owner 本机尚未上云时 TREE_NOT_FOUND 按空列表，不当查询失败', async () => {
    seedTree()
    const { review } = setup({ localTs: null })
    api.listChanges.mockRejectedValue(new ChangeSubmitError('TREE_NOT_FOUND'))

    await review.refresh()

    expect(review.lastError.value).toBeNull()
    expect(review.groups.value).toEqual([])
    expect(review.role.value).toBe('owner')
  })

  it('owner 已有云端时间戳时 TREE_NOT_FOUND 仍是查询失败', async () => {
    seedTree()
    const { review } = setup()
    api.listChanges.mockRejectedValue(new ChangeSubmitError('TREE_NOT_FOUND'))

    await review.refresh()

    expect(review.lastError.value).toMatchObject({ code: 'TREE_NOT_FOUND' })
    expect(review.groups.value).toEqual([])
  })

  it('editor 收到 TREE_NOT_FOUND 仍是查询失败', async () => {
    seedTree()
    const { review } = setup({ localTs: null })
    const list = useTreeListStore()
    list.setTreeRole(TREE_ID, 'editor')
    api.listChanges.mockRejectedValue(new ChangeSubmitError('TREE_NOT_FOUND'))

    await review.refresh()

    expect(review.lastError.value).toMatchObject({ code: 'TREE_NOT_FOUND' })
  })
})

describe('useChangeReview · 多个实例之间的通知', () => {
  /**
   * 状态条与审合抽屉各自 useChangeReview()，是两个独立实例。
   * 抽屉里接受 / 拒绝后，状态条的 ref 副本必须立刻更新，
   * 否则「N 条已合并，待同步」要等到下次 20 秒轮询才出现 ——
   * 用户刚点完接受，状态条却还写着「N 条待合并」。
   */
  it('抽屉接受后，状态条实例无需 refresh 就能看到待同步计数', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review: bar } = setup()
    const drawer = useChangeReview(TREE_ID)
    await bar.refresh()
    await drawer.refresh()
    await nextTick()

    const result = await drawer.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(true)
    await nextTick()
    expect(drawer.localResolvedCount.value).toBe(1)
    expect(bar.localResolvedCount.value).toBe(1)
  })

  it('抽屉拒绝后状态条立刻看到；撤回拒绝后归零', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review: bar } = setup()
    const drawer = useChangeReview(TREE_ID)
    await bar.refresh()
    await drawer.refresh()
    await nextTick()

    await drawer.rejectAll({ submissionId: 's1' })
    await nextTick()
    expect(bar.localResolvedCount.value).toBe(1)

    drawer.undoReject('s1')
    await nextTick()
    expect(bar.localResolvedCount.value).toBe(0)
  })
})

describe('useChangeReview · 清账后广播', () => {
  it('放弃本机改动清空清单后，另一个实例立刻归零', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review: bar } = setup()
    const drawer = useChangeReview(TREE_ID)
    await bar.refresh()
    await drawer.refresh()
    await drawer.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    await nextTick()
    expect(bar.localResolvedCount.value).toBe(1)

    const pull = vi.fn().mockResolvedValue({
      members: [{ id: 1, name: '甲' }], relationships: [], titleAliases: {}, updatedAt: CLOUD_TS,
    })
    const result = await drawer.discardLocalResolved(pull)
    expect(result.ok).toBe(true)
    await nextTick()
    expect(bar.localResolvedCount.value).toBe(0)
  })

  it('同步成功后另一个实例的待同步计数归零', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review: bar } = setup()
    const drawer = useChangeReview(TREE_ID)
    await bar.refresh()
    await drawer.refresh()
    await drawer.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    await nextTick()
    expect(bar.localResolvedCount.value).toBe(1)

    const sync = vi.fn(async () => {
      emulatePublished(['s1'], NEW_TS)
      return { updatedAt: NEW_TS }
    })
    const result = await drawer.syncPending(sync)
    expect(result.ok).toBe(true)
    await nextTick()
    expect(bar.localResolvedCount.value).toBe(0)
  })
})
