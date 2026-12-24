import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 提交包预览（文档 §8.3.1）。
 *
 * 关键约束：
 *   1. 预览只改内存展示，不落盘、不进历史、不记账、不推云端
 *   2. 取消预览整图还原到预览前
 *   3. 与接受共用门槛：未对齐 / 锁定 / 冲突 / 本机有待同步的处理 都不能预览
 *   4. 删除保留幽灵标记，关系删除同理（预览要看得出「将删什么」）
 */

const svc = vi.hoisted(() => ({
  getLocalCloudTs: vi.fn(),
  getLocalCloudHash: vi.fn(),
}))
const api = vi.hoisted(() => ({ listChanges: vi.fn() }))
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

import { useChangePreview } from '../../src/composables/useChangePreview.js'
import { useChangeReview } from '../../src/composables/useChangeReview.js'
import { useChangeSubmit } from '../../src/composables/useChangeSubmit.js'
import { resetPreviewSyncSuppressionForTests } from '../../src/services/previewSyncSuppression.js'
import { useChangeReviewStore } from '../../src/stores/changeReviewStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const TREE_ID = 'tree-preview'
const CLOUD_TS = '2026-12-17T06:47:31.123456+00:00'

function seedTree(members = [], relationships = []) {
  localStorage.setItem(
    `zu_pu_tree_${TREE_ID}`,
    JSON.stringify({ members, relationships, titleAliases: {} }),
  )
}

function member(id, name) {
  return { id, name, gender: 'male', phones: [], attrs: {} }
}

function rel(id, memberId, relatedId, relationType = 'child') {
  return { id, memberId, relatedId, relationType, attrs: {} }
}

const SUB_ID = 'sub-1'

function submission(items) {
  return [
    {
      authorId: 'u1',
      authorName: 'alice@example.com',
      submissions: [
        {
          id: SUB_ID,
          createdAt: '2026-12-17T05:00:00+00:00',
          status: 'pending',
          counts: { total: items.length, pending: items.length, conflict: 0 },
          items,
        },
      ],
    },
  ]
}

function setup({ localTs = CLOUD_TS, members = [], relationships = [], items = [] } = {}) {
  setActivePinia(createPinia())
  seedTree(members, relationships)
  const tree = useTreeStore()
  tree.loadTree(TREE_ID)
  svc.getLocalCloudTs.mockReturnValue(localTs)
  api.listChanges.mockResolvedValue({ role: 'owner', groups: submission(items), updatedAt: CLOUD_TS })
  const review = useChangeReview(TREE_ID)
  const preview = useChangePreview(review, TREE_ID)
  return { tree, review, preview }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  resetPreviewSyncSuppressionForTests()
})

describe('useChangePreview · 进入与还原', () => {
  it('预览新增成员后取消，图与预览前完全一致', async () => {
    const items = [
      {
        id: 'i1',
        kind: 'member_add',
        targetMemberId: 9,
        before: {},
        after: { name: '新人', gender: 'female', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const { tree, review, preview } = setup({ members: [member(1, '甲')], items })
    await review.refresh()

    const snapshot = JSON.parse(JSON.stringify(tree.members))
    const result = await preview.start({ submissionId: SUB_ID, items })
    expect(result.ok).toBe(true)
    expect(tree.members).toHaveLength(2)
    expect(tree.members.some(m => m.id === 9)).toBe(true)
    expect(preview.active.value).toBe(true)

    preview.stop({ silent: true })
    expect(preview.active.value).toBe(false)
    expect(tree.members).toEqual(snapshot)
    // 预览态唯一真相在 store：退出后不该再认为这棵树在预览
    expect(useChangeReviewStore().previewFor(TREE_ID)).toBeNull()
  })

  it('预览删除成员时保留幽灵：图里仍在，但打上待删除标记', async () => {
    const items = [
      {
        id: 'i1',
        kind: 'member_delete',
        targetMemberId: 1,
        before: { name: '甲' },
        after: {},
        status: 'pending',
      },
    ]
    const { tree, review, preview } = setup({
      members: [member(1, '甲'), member(2, '乙')],
      relationships: [rel(10, 1, 2)],
      items,
    })
    await review.refresh()

    const result = await preview.start({ submissionId: SUB_ID, items })
    expect(result.ok).toBe(true)
    // 幽灵：成员仍在图上，便于看出「将删除谁」
    expect(tree.members.some(m => m.id === 1)).toBe(true)
    expect(useChangeReviewStore().previewMarks.memberRemoved).toEqual([1])
    // 闭包连带的关系删除也要留幽灵
    expect(useChangeReviewStore().previewMarks.relationRemoved).toEqual([10])
  })

  it('预览修改成员时显示 after 值并打修改标记', async () => {
    const items = [
      {
        id: 'i1',
        kind: 'member_update',
        targetMemberId: 1,
        before: { name: '甲' },
        after: { name: '甲改' },
        status: 'pending',
      },
    ]
    const { tree, review, preview } = setup({ members: [member(1, '甲')], items })
    await review.refresh()

    await preview.start({ submissionId: SUB_ID, items })
    expect(tree.members.find(m => m.id === 1)?.name).toBe('甲改')
    expect(useChangeReviewStore().previewMarks.memberChanged).toEqual([1])
  })
})

describe('useChangePreview · 门槛与互斥', () => {
  it('本机未对齐云端时不允许预览', async () => {
    const items = [
      {
        id: 'i1',
        kind: 'member_add',
        targetMemberId: 9,
        before: {},
        after: { name: '新人', gender: 'female', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const { tree, review, preview } = setup({ localTs: '2020-01-01T00:00:00+00:00', items })
    await review.refresh()

    const before = JSON.parse(JSON.stringify(tree.members))
    const result = await preview.start({ submissionId: SUB_ID, items })
    expect(result.ok).toBe(false)
    expect(result.reason).toBeTruthy()
    expect(tree.members).toEqual(before)
    expect(preview.active.value).toBe(false)
  })

  it('同作者更晚的锁定包不允许预览', async () => {
    const itemsEarly = [
      {
        id: 'i-early',
        kind: 'member_add',
        targetMemberId: 8,
        before: {},
        after: { name: '早包', gender: 'male', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const itemsLate = [
      {
        id: 'i-late',
        kind: 'member_add',
        targetMemberId: 9,
        before: {},
        after: { name: '晚包', gender: 'female', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const { tree, review, preview } = setup({ members: [member(1, '甲')] })
    api.listChanges.mockResolvedValue({
      role: 'owner',
      groups: [
        {
          authorId: 'u1',
          authorName: 'alice@example.com',
          submissions: [
            {
              id: 'sub-early',
              createdAt: '2026-12-17T05:00:00+00:00',
              status: 'pending',
              counts: { total: 1, pending: 1, conflict: 0 },
              items: itemsEarly,
            },
            {
              id: 'sub-late',
              createdAt: '2026-12-17T06:00:00+00:00',
              status: 'pending',
              counts: { total: 1, pending: 1, conflict: 0 },
              items: itemsLate,
            },
          ],
        },
      ],
      updatedAt: CLOUD_TS,
    })
    await review.refresh()

    const result = await preview.start({ submissionId: 'sub-late', items: itemsLate })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('需先合并该协作者更早的提交')
    expect(preview.active.value).toBe(false)
    expect(tree.members.some(m => m.id === 9)).toBe(false)
  })

  it('已有已合并待同步的内容时不允许预览其它包', async () => {
    const pendingItems = [
      {
        id: 'i-pending',
        kind: 'member_add',
        targetMemberId: 9,
        before: {},
        after: { name: '新人', gender: 'female', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const { tree, review, preview } = setup({ members: [member(1, '甲')] })
    api.listChanges.mockResolvedValue({
      role: 'owner',
      groups: [
        {
          authorId: 'u1',
          authorName: 'alice@example.com',
          submissions: [
            {
              id: 'sub-pending',
              createdAt: '2026-12-17T05:00:00+00:00',
              status: 'pending',
              counts: { total: 1, pending: 1, conflict: 0 },
              items: pendingItems,
            },
          ],
        },
      ],
      updatedAt: CLOUD_TS,
    })
    await review.refresh()
    // 模拟「已合并到本机、尚未同步」：状态仍是 pending，本机清单记着它
    await review.applySelection({
      submissionId: 'sub-pending',
      items: review.groups.value[0].submissions[0].items,
      selectedIds: ['i-pending'],
    })
    expect(review.hasPendingAccepted.value).toBe(true)

    const result = await preview.start({ submissionId: 'sub-pending', items: pendingItems })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('需先同步本机已处理的变更，再预览其它提交')
    expect(preview.active.value).toBe(false)
  })

  it('存在冲突条目时不允许预览', async () => {
    const items = [
      {
        id: 'i1',
        kind: 'member_update',
        targetMemberId: 1,
        before: { name: '旧名' },
        after: { name: '新名' },
        status: 'pending',
      },
    ]
    // 正式版姓名已不是 before：detectConflicts 应报冲突
    const { review, preview } = setup({ members: [member(1, '已改')], items })
    await review.refresh()

    const result = await preview.start({ submissionId: SUB_ID, items })
    expect(result.ok).toBe(false)
    expect(preview.active.value).toBe(false)
  })

  it('已在预览 A 包时预览 B 包：先还原再套用 B', async () => {
    const itemsA = [
      {
        id: 'i1',
        kind: 'member_add',
        targetMemberId: 91,
        before: {},
        after: { name: '甲新增', gender: 'male', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const itemsB = [
      {
        id: 'i2',
        kind: 'member_add',
        targetMemberId: 92,
        before: {},
        after: { name: '乙新增', gender: 'male', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const { tree, review, preview } = setup({ members: [member(1, '甲')] })
    api.listChanges.mockResolvedValue({
      role: 'owner',
      groups: [
        {
          authorId: 'u1',
          authorName: 'alice@example.com',
          submissions: [
            {
              id: 'sub-A',
              createdAt: '2026-12-17T05:00:00+00:00',
              status: 'pending',
              counts: { total: 1, pending: 1, conflict: 0 },
              items: itemsA,
            },
          ],
        },
        {
          authorId: 'u2',
          authorName: 'bob@example.com',
          submissions: [
            {
              id: 'sub-B',
              createdAt: '2026-12-17T06:00:00+00:00',
              status: 'pending',
              counts: { total: 1, pending: 1, conflict: 0 },
              items: itemsB,
            },
          ],
        },
      ],
      updatedAt: CLOUD_TS,
    })
    await review.refresh()

    expect((await preview.start({ submissionId: 'sub-A', items: itemsA })).ok).toBe(true)
    expect(tree.members.some(m => m.id === 91)).toBe(true)

    expect((await preview.start({ submissionId: 'sub-B', items: itemsB })).ok).toBe(true)
    // A 的临时成员必须已被还原掉
    expect(tree.members.some(m => m.id === 91)).toBe(false)
    expect(tree.members.some(m => m.id === 92)).toBe(true)
    expect(preview.submissionId.value).toBe('sub-B')
  })

  it('stopBeforeFormal 会退出预览，供接受/同步前调用', async () => {
    const items = [
      {
        id: 'i1',
        kind: 'member_add',
        targetMemberId: 9,
        before: {},
        after: { name: '新人', gender: 'female', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const { tree, review, preview } = setup({ members: [member(1, '甲')], items })
    await review.refresh()
    await preview.start({ submissionId: SUB_ID, items })

    expect(preview.stopBeforeFormal()).toBe(true)
    expect(preview.active.value).toBe(false)
    expect(tree.members.some(m => m.id === 9)).toBe(false)
    // 已退出：再次调用不做事
    expect(preview.stopBeforeFormal()).toBe(false)
  })

  it('预览不改动已提交基线、不记账', async () => {
    const items = [
      {
        id: 'i1',
        kind: 'member_add',
        targetMemberId: 9,
        before: {},
        after: { name: '新人', gender: 'female', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const { review, preview } = setup({ members: [member(1, '甲')], items })
    await review.refresh()
    const baseBefore = localStorage.getItem(`zu_pu_submitted_base_${TREE_ID}`)

    await preview.start({ submissionId: SUB_ID, items })
    expect(review.hasPendingAccepted.value).toBe(false)
    // 预览不落盘：本地数据键仍是预览前内容
    const stored = JSON.parse(localStorage.getItem(`zu_pu_tree_${TREE_ID}`))
    expect(stored.members).toHaveLength(1)
    expect(localStorage.getItem(`zu_pu_submitted_base_${TREE_ID}`)).toBe(baseBefore)
  })

  it('预览中的临时成员不计入「待提交」', async () => {
    const items = [
      {
        id: 'i1',
        kind: 'member_add',
        targetMemberId: 9,
        before: {},
        after: { name: '新人', gender: 'female', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const { review, preview } = setup({ members: [member(1, '甲')], items })
    const submit = useChangeSubmit(TREE_ID)
    await review.refresh()
    submit.ensureBase()
    expect(submit.pendingCount.value).toBe(0)

    await preview.start({ submissionId: SUB_ID, items })
    // 预览只借用画布：状态条不能因此变成「1 处待提交」
    expect(submit.pendingCount.value).toBe(0)

    preview.stop({ silent: true })
    expect(submit.pendingCount.value).toBe(0)
  })
})

describe('useChangePreview · 抑制同步标记不泄漏', () => {
  /**
   * 退出预览会记下「下一次该树的 watcher 只落盘、不同步」。
   * useCloudSync 的 watcher 只有在真的发生数据变化时才消费这个标记。
   * 若预览中途没有引起任何变化（例如预览的包没有任何条目生效，
   * 或画布已被别的路径还原），标记就一直留着 —— 下一次真实编辑
   * 会被误判成「预览还原」，跳过云端同步。
   */
  it('连续两次预览 / 取消，suppression 只应留下一次', async () => {
    // 直接检验一次性标记的语义（与「哪棵树在预览」是两件事，后者只看 store）
    const { markPreviewEnded, consumePreviewSyncSuppression } =
      await import('../../src/services/previewSyncSuppression.js')
    resetPreviewSyncSuppressionForTests()

    for (let i = 0; i < 2; i++) {
      markPreviewEnded(TREE_ID)
    }

    // 只有一次消费机会：第一次拿到 true，第二次必须是 false
    expect(consumePreviewSyncSuppression(TREE_ID)).toBe(true)
    expect(consumePreviewSyncSuppression(TREE_ID)).toBe(false)
  })
})

describe('预览态的唯一真相在 store', () => {
  /**
   * 「哪棵树在预览」只能有一处记录（changeReviewStore.previewTreeId）。
   * 早先 previewGuard 里还存了一份 previewingId，两处要各自 begin/end，
   * 任何一条路径漏掉一边就会出现「画布仍只读但已不认为在预览」这类错位。
   */
  it('进入预览即写入 store，退出后清空；不依赖任何模块级镜像', async () => {
    const items = [
      {
        id: 'i1',
        kind: 'member_add',
        targetMemberId: 9,
        before: {},
        after: { name: '新人', gender: 'female', phones: [], attrs: {} },
        status: 'pending',
      },
    ]
    const { review, preview } = setup({ members: [member(1, '甲')], items })
    await review.refresh()
    const store = useChangeReviewStore()

    expect(store.previewFor(TREE_ID)).toBeNull()

    await preview.start({ submissionId: SUB_ID, items })
    expect(store.previewFor(TREE_ID)?.submissionId).toBe(SUB_ID)

    preview.stop({ silent: true })
    expect(store.previewFor(TREE_ID)).toBeNull()
  })

  it('exitPreview 还原快照 + 记抑制 + 清状态，三件事成套', async () => {
    const { exitPreview, consumePreviewSyncSuppression } =
      await import('../../src/services/previewSyncSuppression.js')
    const store = useChangeReviewStore()
    const tree = useTreeStore()
    tree.loadTree(TREE_ID)

    const snapshot = {
      members: [member(1, '甲')],
      relationships: [],
      titleAliases: {},
    }
    store.setPreview(TREE_ID, SUB_ID, {}, snapshot)
    tree.members = [member(1, '甲'), member(9, '预览的人')]

    exitPreview({ treeStore: tree, reviewStore: store }, { treeId: TREE_ID, snapshot })

    expect(tree.members.map(m => m.id)).toEqual([1])
    expect(store.previewFor(TREE_ID)).toBeNull()
    expect(consumePreviewSyncSuppression(TREE_ID)).toBe(true)
  })
})
