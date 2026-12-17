import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

/**
 * owner 审合链路：写入本机 → 发布 → 记账。
 *
 * 关键回归点：
 *   1. 记账必须在 push 成功之后（不允许「列表已接受、云端没变」）
 *   2. 发布失败 / 被取消 → 整批回滚，item 保持 pending
 *   3. 依赖闭包：接受删除成员时连带关系删除，避免 GT001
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
  status: 'pending',
}

const OPEN_SUB = {
  id: 's1',
  authorId: 'editor-1',
  basedOnUpdatedAt: CLOUD_TS,
  status: 'pending',
  createdAt: '2026-12-16T10:00:00.000Z',
  counts: { total: 1, pending: 1, accepted: 0, rejected: 0, conflict: 0 },
  items: [ITEM_ADD],
}

function mockOwnerGroups(submissions, { authorId = 'editor-1', authorName = '李明' } = {}) {
  api.listChanges.mockResolvedValue({
    role: 'owner',
    updatedAt: CLOUD_TS,
    groups: [{
      authorId,
      authorName,
      authorActive: true,
      submissions,
    }],
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  // 默认：同作者一笔开放包，满足 applySelection / rejectAll 的顺序校验
  mockOwnerGroups([OPEN_SUB])
  api.resolveAllChanges.mockResolvedValue({ status: 'rejected' })
})

describe('useChangeReview · 写入本机（阶段一）', () => {
  it('应用条目到本机树，但不发布', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const publish = vi.fn()

    const result = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(result.ok).toBe(true)
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
    expect(publish).not.toHaveBeenCalled()
    expect(api.resolveAllChanges).not.toHaveBeenCalled()
    expect(review.hasUnpublished.value).toBe(true)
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
        status: 'pending',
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
        status: 'pending',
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

  it('同一提交已写入本机后不可再写', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    const again = await review.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })

    expect(again.ok).toBe(false)
    expect(again.reason).toContain('已写入本机')
  })
})

describe('useChangeReview · 发布并记账（阶段二）', () => {
  it('发布成功后才整包记账，且带 appliedUpdatedAt', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(api.resolveAllChanges).not.toHaveBeenCalled()

    const result = await review.publishPending(publish)

    expect(result.ok).toBe(true)
    expect(result.count).toBe(1)
    // publish 的签名是 (treeId)：本机树已在阶段一写好，发布方自己从 store 读图
    expect(publish).toHaveBeenCalledWith(TREE_ID, { resolvingSubmissionIds: ['s1'] })
    expect(api.resolveAllChanges).toHaveBeenCalledWith({
      submissionId: 's1',
      decision: 'accept',
      appliedUpdatedAt: NEW_TS,
    })
  })

  it('发布被取消（收缩拦截）→ 整批回滚，不记账', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const publish = vi.fn().mockResolvedValue(null)

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(tree.members.map(m => m.id)).toEqual([1, 9])

    const result = await review.publishPending(publish)

    expect(result.ok).toBe(false)
    expect(result.reason).toContain('已回滚')
    // 本机回到写入前
    expect(tree.members.map(m => m.id)).toEqual([1])
    expect(api.resolveAllChanges).not.toHaveBeenCalled()
    expect(review.hasUnpublished.value).toBe(false)
  })

  it('发布抛错 → 整批回滚，不记账', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const publish = vi.fn().mockRejectedValue(new Error('GM409'))

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    const result = await review.publishPending(publish)

    expect(result.ok).toBe(false)
    expect(tree.members.map(m => m.id)).toEqual([1])
    expect(api.resolveAllChanges).not.toHaveBeenCalled()
  })

  it('没有待发布内容时直接返回', async () => {
    seedTree()
    const { review } = setup()
    const result = await review.publishPending(vi.fn())
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('没有待发布的变更')
  })

  it('仍有未处理开放包时禁止立即发布', async () => {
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
    api.listChanges.mockResolvedValue({
      role: 'owner',
      updatedAt: CLOUD_TS,
      groups: [
        {
          authorId: 'editor-1',
          authorName: 'alice@example.com',
          authorActive: true,
          submissions: [OPEN_SUB],
        },
        {
          authorId: 'editor-2',
          authorName: 'bob@example.com',
          authorActive: true,
          submissions: [other],
        },
      ],
    })
    const { review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })

    await review.refresh()
    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(review.canPublishNow.value).toBe(false)

    const result = await review.publishPending(publish)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('请先处理完所有提交')
    expect(publish).not.toHaveBeenCalled()
    expect(api.resolveAllChanges).not.toHaveBeenCalled()
  })

  it('确认接受失败时提示，不回滚本机，并保留清单供重试', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })
    api.resolveAllChanges.mockRejectedValue(new Error('NOT_PUBLISHED'))

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    const result = await review.publishPending(publish)

    expect(result.ok).toBe(false)
    expect(result.needsRecord).toBe(true)
    expect(result.count).toBe(0)
    // 本机已发布，不能因为记账失败就回滚（那会让云端与本机不一致）
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
    expect(review.hasUnpublished.value).toBe(true)
    expect(review.needsRecord.value).toBe(true)
    expect(review.canPublishNow.value).toBe(false)
    expect(review.canRecordNow.value).toBe(true)
    expect(msg.warning).toHaveBeenCalledWith(
      expect.stringContaining('确认接受'),
    )
    // 已发布后不可撤回本机（会与云端分叉）
    const discard = review.discardPending()
    expect(discard.ok).toBe(false)
    expect(discard.reason).toContain('不能撤回')
    expect(tree.members.map(m => m.id)).toEqual([1, 9])
  })

  it('重试确认只调 resolveAll，不再 push', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })
    api.resolveAllChanges
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ status: 'accepted' })

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    await review.publishPending(publish)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(review.needsRecord.value).toBe(true)

    // 云端已推进到本次 push 的版本
    mockOwnerGroups([OPEN_SUB])
    api.listChanges.mockResolvedValue({
      role: 'owner',
      updatedAt: NEW_TS,
      groups: [{ authorId: 'editor-1', authorName: '李明', authorActive: true, submissions: [OPEN_SUB] }],
    })

    const retry = await review.publishPending(publish)
    expect(retry.ok).toBe(true)
    expect(retry.count).toBe(1)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(api.resolveAllChanges).toHaveBeenCalledTimes(2)
    expect(api.resolveAllChanges).toHaveBeenLastCalledWith({
      submissionId: 's1',
      decision: 'accept',
      appliedUpdatedAt: NEW_TS,
    })
    expect(review.hasUnpublished.value).toBe(false)
    expect(review.needsRecord.value).toBe(false)
  })

  it('补确认前云端又被推进 → 不重试，提示重新处理', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { review } = setup()
    const publish = vi.fn().mockResolvedValue({ updatedAt: NEW_TS })
    api.resolveAllChanges.mockRejectedValueOnce(new Error('network'))

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    await review.publishPending(publish)

    // 云端已不是那次 push 的版本（例如别的设备推过）
    const retry = await review.publishPending(publish)
    expect(retry.ok).toBe(false)
    expect(retry.reason).toContain('云端已被更新')
    expect(publish).toHaveBeenCalledTimes(1)
    expect(api.resolveAllChanges).toHaveBeenCalledTimes(1)
    // 补记账已无意义：清掉待记账标记，包在服务端仍开放，回列表重新处理
    expect(review.hasUnpublished.value).toBe(false)
    expect(review.needsRecord.value).toBe(false)
  })
})

describe('useChangeReview · 撤回本机写入', () => {
  it('discardPending 回到写入前快照', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, review } = setup()

    await review.applySelection({ submissionId: 's1', items: [ITEM_ADD], selectedIds: ['i1'] })
    expect(tree.members.map(m => m.id)).toEqual([1, 9])

    review.discardPending()
    expect(tree.members.map(m => m.id)).toEqual([1])
    expect(review.hasUnpublished.value).toBe(false)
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

  it('写入本机时跳过更早开放包 → 拒绝', async () => {
    seedTree([{ id: 1, name: '甲' }])
    mockOwnerGroups([OPEN_SUB, LATER_SUB])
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
    mockOwnerGroups([OPEN_SUB, LATER_SUB])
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
    api.listChanges.mockResolvedValue({
      role: 'owner',
      updatedAt: CLOUD_TS,
      groups: [
        { authorId: 'editor-1', authorName: '李明', authorActive: true, submissions: [OPEN_SUB, LATER_SUB] },
        { authorId: 'editor-2', authorName: '王芳', authorActive: true, submissions: [other] },
      ],
    })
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

  it('未发布清单按树隔离；同树多实例共享 store', async () => {
    seedTree([{ id: 1, name: '甲' }])
    setActivePinia(createPinia())
    const tree = useTreeStore()
    tree.loadTree(TREE_ID)
    svc.getLocalCloudTs.mockReturnValue(CLOUD_TS)

    const reviewA = useChangeReview(TREE_ID)
    const reviewB = useChangeReview(TREE_ID)
    const reviewOther = useChangeReview('tree-2')

    await reviewA.applySelection({
      submissionId: 's1',
      items: [ITEM_ADD],
      selectedIds: ['i1'],
    })
    expect(reviewA.hasUnpublished.value).toBe(true)
    // 状态条与抽屉各调一次 composable，必须看到同一份清单
    expect(reviewB.hasUnpublished.value).toBe(true)
    expect(reviewB.pendingResolutions.value).toEqual(reviewA.pendingResolutions.value)
    expect(reviewOther.hasUnpublished.value).toBe(false)

    const treeIdRef = ref(TREE_ID)
    const reviewSwitch = useChangeReview(treeIdRef)
    expect(reviewSwitch.hasUnpublished.value).toBe(true)
    treeIdRef.value = 'tree-2'
    expect(reviewSwitch.hasUnpublished.value).toBe(false)
    expect(reviewSwitch.pendingResolutions.value).toEqual([])
    expect(reviewSwitch.groups.value).toEqual([])
    // 共享清单仍挂在原树上，由状态条切激活树时 clearUnpublished
    expect(reviewA.hasUnpublished.value).toBe(true)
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
    counts: { total: 1, pending: 1, accepted: 0, rejected: 0, conflict: 0 },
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
    const later = {
      ...SUB,
      id: 's2',
      createdAt: '2026-12-16T12:00:00.000Z',
    }
    const earlier = {
      ...SUB,
      id: 's1',
      createdAt: '2026-12-16T10:00:00.000Z',
    }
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
})
