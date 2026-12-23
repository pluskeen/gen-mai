import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

/**
 * owner 审合链路（§11 提交级状态机）：
 *   接受 = 写本地 + 状态置 accepted（一次调用，不再等 push）
 *   发布 = push_tree；成功后 updated_at 推进，accepted 包自然变成「已发布」
 *
 * 关键回归点：
 *   1. resolved_at 取接受时刻 —— 若取 push 之后，每个刚发布的包都会被
 *      永久判成待发布
 *   2. resolveAll 失败必须回滚本地，避免「本地有内容、服务端不知道」
 *   3. 发布闸门把待发布 accepted 也算未结案，publishPending 必须带 resolvingSubmissionIds
 *   4. 依赖闭包：接受删除成员时连带关系删除，避免 GT001
 */

const svc = vi.hoisted(() => ({
  getLocalCloudTs: vi.fn(),
}))

const api = vi.hoisted(() => ({
  listChanges: vi.fn(),
  resolveAllChanges: vi.fn(),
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
import { ChangeSubmitError } from '../../src/services/changeSubmit.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const TREE_ID = 'tree-1'
const CLOUD_TS = '2026-12-15T06:47:31.123456+00:00'
const NEW_TS = '2026-12-15T07:00:00.654321+00:00'
/** 接受写入的状态时间戳：必须晚于 CLOUD_TS、早于发布后的 NEW_TS */
const ACCEPTED_AT = '2026-12-15T06:55:00.000000+00:00'

function seedTree(members = [], relationships = []) {
  localStorage.setItem(
    `zu_pu_tree_${TREE_ID}`,
    JSON.stringify({ members, relationships, titleAliases: {} }),
  )
}

function setup({ localTs = CLOUD_TS } = {}) {
  setActivePinia(createPinia())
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

/** 已接受但尚未发布：内容在 owner 本地 */
const ACCEPTED_SUB = {
  ...OPEN_SUB,
  status: 'accepted',
  resolvedAt: ACCEPTED_AT,
}

/**
 * 有状态的列表 mock：resolveAll 会把包状态改掉，
 * 这样 applySelection 内部的 refresh 能读到「已接受」。
 */
let currentGroups = []

function setGroups(groups) {
  currentGroups = groups
  api.listChanges.mockImplementation(async ({ treeId }) => ({
    role: 'owner',
    updatedAt: CLOUD_TS,
    // 非本树返回空：保持「别的树没有提交」的语义
    groups: treeId === TREE_ID ? currentGroups : [],
  }))
}

function mockOwnerGroups(submissions, { authorId = 'editor-1', authorName = '李明' } = {}) {
  setGroups([{ authorId, authorName, authorActive: true, submissions }])
}

/** 模拟服务端接受：把该包标成 accepted 并回写 resolved_at */
function emulateAccept(submissionId, resolvedAt = ACCEPTED_AT) {
  for (const g of currentGroups) {
    for (const s of g.submissions) {
      if (s.id !== submissionId) continue
      s.status = 'accepted'
      s.resolvedAt = resolvedAt
    }
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  // 默认：同作者一笔开放包，满足 applySelection / rejectAll 的顺序校验
  mockOwnerGroups([structuredClone(OPEN_SUB)])
  api.resolveAllChanges.mockImplementation(async ({ submissionId, decision }) => {
    if (decision === 'accept') emulateAccept(submissionId)
    return { status: decision === 'accept' ? 'accepted' : 'rejected', resolvedAt: ACCEPTED_AT }
  })
})

describe('useChangeReview · 接受 = 写本地 + 落状态（单阶段）', () => {
  it('写本地并当场把状态置 accepted，不等 push', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(true)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
    // resolveAll 当场写状态，不传 appliedUpdatedAt
    expect(api.resolveAllChanges).toHaveBeenCalledWith({
      submissionId: 's1',
      decision: 'accept',
    })
    // 已接受未发布 → 计入待发布
    expect(review.hasUnpublished.value).toBe(true)
    expect(review.unpublishedCount.value).toBe(1)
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
    expect(api.resolveAllChanges).not.toHaveBeenCalled()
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
    // 关系被闭包连带删除，避免推送时 GT001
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
  })

  it('接受后的图若姓名为空 → 校验拦住，不写入', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const { validateFamilyData } = await import('../../src/utils/dataValidator.js')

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
    expect(api.resolveAllChanges).not.toHaveBeenCalled()
  })

  it('已结案的包不可重复接受', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()
    mockOwnerGroups([structuredClone(ACCEPTED_SUB)])
    await review.refresh()

    const again = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(again.ok).toBe(false)
    expect(again.reason).toContain('已处理')
  })

  it('状态落库失败 → 回滚本地，不留「本地有内容、服务端不知道」', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    api.resolveAllChanges.mockRejectedValue(new Error('network'))

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(false)
    expect(result.reason).toContain('network')
    expect(tree.members.map(m => m.id)).toEqual([1])
    expect(review.hasUnpublished.value).toBe(false)
  })
})

describe('useChangeReview · 发布', () => {
  it('发布成功即「已发布」：不再补调 resolveAll', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(api.resolveAllChanges).toHaveBeenCalledTimes(1)

    // 发布后服务端 updated_at 推进到 NEW_TS；包仍是 accepted，resolved_at 更早 → 已发布
    const result = await review.publishPending(publish)

    expect(result.ok).toBe(true)
    expect(result.count).toBe(1)
    // 发布方自己从 store 读图，只传 treeId + 豁免清单
    expect(publish).toHaveBeenCalledWith(TREE_ID, { resolvingSubmissionIds: ['s1'] })
  })

  it('本机未对齐云端时禁止发布', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup({ localTs: '2026-12-14T00:00:00.000000+00:00' })
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })
    mockOwnerGroups([structuredClone(ACCEPTED_SUB)])
    await review.refresh()

    const result = await review.publishPending(publish)
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('尚未对齐')
    expect(publish).not.toHaveBeenCalled()
  })

  it('已接受包无法写入本机时禁止发布', async () => {
    seedTree([{ id: 1, name: '甲' }, { id: 9, name: '另一个新人' }])
    mockOwnerGroups([structuredClone(ACCEPTED_SUB)])
    const { tree, review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })
    await review.refresh()

    const result = await review.publishPending(publish)
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('尚未写入本机')
    expect(publish).not.toHaveBeenCalled()
    expect(tree.members[1].name).toBe('另一个新人')
  })

  it('闸门把待发布 accepted 也当未结案：发布必须带上豁免清单', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    await review.publishPending(publish)

    const [, options] = publish.mock.calls[0]
    expect(options.resolvingSubmissionIds).toContain('s1')
  })

  it('没有待发布内容时直接返回', async () => {
    seedTree()
    const { review } = setup()
    const result = await review.publishPending(vi.fn())
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('没有待发布的变更')
  })

  it('仍有未处理的 pending 包时禁止立即发布', async () => {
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
    // 两位不同作者各一笔：可分别接受，但未处理完不能发布
    setGroups([
      { authorId: 'editor-1', authorName: 'alice@example.com', authorActive: true, submissions: [structuredClone(OPEN_SUB)] },
      { authorId: 'editor-2', authorName: 'bob@example.com', authorActive: true, submissions: [other] },
    ])
    const { review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })

    await review.refresh()
    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(review.canPublishNow.value).toBe(false)

    const result = await review.publishPending(publish)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('请先处理完所有提交')
    expect(publish).not.toHaveBeenCalled()
  })

  it('发布被取消 → 不回滚：内容与 accepted 状态都保留，可重试', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const publish = vi.fn().mockResolvedValue(null)

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    const result = await review.publishPending(publish)

    expect(result.ok).toBe(false)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
    expect(review.hasUnpublished.value).toBe(true)
  })

  it('发布抛错 → 不回滚，仍是待发布', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const publish = vi.fn().mockRejectedValue(new Error('GM409'))

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    const result = await review.publishPending(publish)

    expect(result.ok).toBe(false)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
    expect(review.hasUnpublished.value).toBe(true)
  })
})

describe('useChangeReview · 拒绝', () => {
  it('整包拒绝', async () => {
    seedTree()
    const { review } = setup()
    const result = await review.rejectAll({ submissionId: 's1', note: '不合适' })
    expect(result.ok).toBe(true)
    expect(api.resolveAllChanges).toHaveBeenCalledWith({
      submissionId: 's1',
      decision: 'reject',
      note: '不合适',
    })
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
    expect(api.resolveAllChanges).not.toHaveBeenCalled()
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

describe('useChangeReview · 多实例共享', () => {
  it('同一棵树的多实例看到同一份查询结果；换树后清空', async () => {
    seedTree([{ id: 1, name: '甲' }])
    setActivePinia(createPinia())
    const tree = useTreeStore()
    tree.loadTree(TREE_ID)
    svc.getLocalCloudTs.mockReturnValue(CLOUD_TS)
    mockOwnerGroups([structuredClone(ACCEPTED_SUB)])

    const reviewA = useChangeReview(TREE_ID)
    const reviewB = useChangeReview(TREE_ID)
    const reviewOther = useChangeReview('tree-2')

    await reviewA.refresh()
    await reviewB.refresh()
    // 状态条与抽屉各调一次 composable，各自查询但结论一致
    expect(reviewA.hasUnpublished.value).toBe(true)
    expect(reviewB.hasUnpublished.value).toBe(true)
    expect(reviewA.unpublishedCount.value).toBe(reviewB.unpublishedCount.value)

    await reviewOther.refresh()
    expect(reviewOther.hasUnpublished.value).toBe(false)

    const treeIdRef = ref(TREE_ID)
    const reviewSwitch = useChangeReview(treeIdRef)
    await reviewSwitch.refresh()
    expect(reviewSwitch.hasUnpublished.value).toBe(true)
    treeIdRef.value = 'tree-2'
    expect(reviewSwitch.hasUnpublished.value).toBe(false)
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

describe('useChangeReview · 已发布 / 待发布推导', () => {
  it('resolved_at 早于 updated_at → 已发布，不再计入待发布', async () => {
    seedTree([{ id: 1, name: '甲' }])
    // updatedAt 已推进到 NEW_TS（> resolved_at）→ 已发布
    currentGroups = [{ authorId: 'editor-1', authorName: '李明', authorActive: true, submissions: [structuredClone(ACCEPTED_SUB)] }]
    api.listChanges.mockImplementation(async () => ({
      role: 'owner',
      updatedAt: NEW_TS,
      groups: currentGroups,
    }))
    const { review } = setup()

    await review.refresh()

    expect(review.hasUnpublished.value).toBe(false)
    expect(review.unpublishedCount.value).toBe(0)
    // owner 可见列表不再带已发布包（§11.2）
    expect(review.publishedCount.value).toBe(0)
    expect(review.groups.value).toEqual([])
  })

  it('resolved_at 晚于 updated_at → 待发布', async () => {
    seedTree([{ id: 1, name: '甲' }])
    mockOwnerGroups([structuredClone(ACCEPTED_SUB)])
    const { review } = setup()

    await review.refresh()

    expect(review.hasUnpublished.value).toBe(true)
    expect(review.publishedCount.value).toBe(0)
  })
})

describe('useChangeReview · 跨设备物化', () => {
  it('把已接受未发布的包补写进本机', async () => {
    // 本机只有 1 号成员；s1 已接受未发布，应被补写上 9 号
    seedTree([{ id: 1, name: '甲' }])
    mockOwnerGroups([structuredClone(ACCEPTED_SUB)])
    const { tree, review } = setup()

    await review.refresh()
    const result = await review.materializeLocal()

    expect(result.applied).toHaveLength(1)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
  })

  it('幂等：重复物化不重复写入', async () => {
    seedTree([{ id: 1, name: '甲' }])
    mockOwnerGroups([structuredClone(ACCEPTED_SUB)])
    const { tree, review } = setup()

    await review.refresh()
    await review.materializeLocal()
    await review.materializeLocal()

    expect(tree.members.map(m => m.id)).toEqual([1, 9])
  })

  it('已发布的内容不重复物化（云端版本里已经有了）', async () => {
    seedTree([{ id: 1, name: '甲' }])
    currentGroups = [{ authorId: 'editor-1', authorName: '李明', authorActive: true, submissions: [structuredClone(ACCEPTED_SUB)] }]
    api.listChanges.mockImplementation(async () => ({
      role: 'owner',
      updatedAt: NEW_TS, // 已推进 → s1 判为已发布
      groups: currentGroups,
    }))
    const { tree, review } = setup()

    await review.refresh()
    const result = await review.materializeLocal()

    expect(result.applied).toEqual([])
    expect(tree.members.map(m => m.id)).toEqual([1])
  })

  it('真冲突时跳过并报告，不改本机', async () => {
    seedTree([{ id: 1, name: '甲' }, { id: 9, name: '另一个新人' }])
    mockOwnerGroups([structuredClone(ACCEPTED_SUB)])
    const { tree, review } = setup()

    await review.refresh()
    const result = await review.materializeLocal()

    expect(result.applied).toEqual([])
    expect(result.skipped).toHaveLength(1)
    expect(tree.members[1].name).toBe('另一个新人')
  })

  it('commit=false 只预演不写本机', async () => {
    seedTree([{ id: 1, name: '甲' }])
    mockOwnerGroups([structuredClone(ACCEPTED_SUB)])
    const { tree, review } = setup()

    await review.refresh()
    const result = await review.materializeLocal({ commit: false })

    expect(result.applied).toHaveLength(1)
    expect(tree.members.map(m => m.id)).toEqual([1])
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
    list.trees.push({ id: TREE_ID, name: '共享谱', myRole: 'editor' })
    list.activeTreeId = TREE_ID
    api.listChanges.mockRejectedValue(new ChangeSubmitError('TREE_NOT_FOUND'))

    await review.refresh()

    expect(review.lastError.value).toMatchObject({ code: 'TREE_NOT_FOUND' })
  })
})
