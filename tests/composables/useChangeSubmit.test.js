import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 协作者提交链路：diff → 提交 → 基线推进。
 *
 * 关键回归点：
 *   1. 基线时间戳必须字符串原样透传（微秒精度，一旦 Date 化就永久 BASE_STALE）
 *   2. 提交成功后基线推进，已交内容不再出现在下次 diff
 *   3. 基线落后于云端时禁止提交（提交按钮置灰 + 给出原因）
 */

const svc = vi.hoisted(() => ({
  getCloudUpdatedAt: vi.fn(),
  getLocalCloudTs: vi.fn(),
  getLocalCloudHash: vi.fn(),
  setLocalCloudHash: vi.fn(),
  setLocalCloudTs: vi.fn(),
  pullTree: vi.fn(),
}))

const api = vi.hoisted(() => ({
  submitChanges: vi.fn(),
  listChanges: vi.fn(),
}))

vi.mock('../../src/services/syncService.js', () => svc)
vi.mock('../../src/services/changeSubmit.js', async () => {
  const actual = await vi.importActual('../../src/services/changeSubmit.js')
  return { ...actual, ...api }
})

import { useChangeSubmit, CHANGE_STATUS } from '../../src/composables/useChangeSubmit.js'
import { getSubmittedBase } from '../../src/services/changeBase.js'
import { ChangeSubmitError } from '../../src/services/changeSubmit.js'
import {
  addAcceptedSubmissions,
  addRejectedSubmissions,
  getAcceptedSubmissions,
  getRejectedSubmissions,
} from '../../src/services/localReviewDecisions.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const TREE_ID = 'tree-1'
const CLOUD_TS = '2026-12-15T06:47:31.123456+00:00'
const CLOUD_HASH = 'h-current'

function seedTree(members = [], relationships = []) {
  localStorage.setItem(
    `zu_pu_tree_${TREE_ID}`,
    JSON.stringify({ members, relationships, titleAliases: {} }),
  )
}

function setup({ localTs = CLOUD_TS, cloudTs = CLOUD_TS, localHash = CLOUD_HASH } = {}) {
  setActivePinia(createPinia())
  const tree = useTreeStore()
  const submit = useChangeSubmit(TREE_ID)

  // 模拟「刚拉取完云端」：本机时间戳 / 指纹 = 云端
  svc.getLocalCloudTs.mockReturnValue(localTs)
  svc.getLocalCloudHash.mockReturnValue(localHash)
  svc.getCloudUpdatedAt.mockResolvedValue(cloudTs)

  return { tree, submit }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  api.submitChanges.mockResolvedValue({ submission: { id: 's1' } })
  api.listChanges.mockResolvedValue({ submissions: [], contentHash: CLOUD_HASH })
})

describe('useChangeSubmit · 基线与 diff', () => {
  it('首次编辑时用当前本机树建立基线，diff 只含本次改动', () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)

    // 建基线：当前树 = 基线，此时无改动
    submit.ensureBase()
    expect(submit.pendingCount.value).toBe(0)

    tree.members.push({ id: 2, name: '乙' })
    expect(submit.pendingCount.value).toBe(1)
    expect(submit.pendingItems.value[0].kind).toBe('member_add')
  })

  it('没有云端时间戳时不能建基线（必须先同步）', () => {
    seedTree()
    const { tree, submit } = setup({ localTs: null })
    tree.loadTree(TREE_ID)

    expect(submit.ensureBase()).toBeNull()
    expect(submit.pendingCount.value).toBe(0)
  })

  /**
   * 回归：接受邀请后进入 /app 就提示「27 处待提交」（实测 14 人 + 13 关系）。
   *
   * ChangeStatusBar 是常驻组件，immediate watcher 在子组件 setup 阶段就刷新，
   * 那时父组件 Home.onMounted 的 treeStore.loadTree() 还没跑，内存里 members=[]。
   * 若此时建基线，基线固化成空图 → 随后装载出的整棵树全被判成新增。
   * 由 ensureBase 的 `loadedTreeId === 当前树` 硬前提挡住。
   */
  it('内存里还没装载这棵树时，不得建立基线（防整棵树被判成新增）', () => {
    seedTree([{ id: 1, name: '甲' }, { id: 2, name: '乙' }])
    const { tree, submit } = setup()

    // 还没 loadTree：模拟 /app 刚挂载、Home.onMounted 未执行的瞬间
    expect(tree.loadedTreeId).toBeNull()
    expect(submit.ensureBase()).toBeNull()
    expect(getSubmittedBase(TREE_ID)).toBeNull()

    // 装载之后才允许建基线，且基线内容就是这棵树本身
    tree.loadTree(TREE_ID)
    const base = submit.ensureBase()
    expect(base).not.toBeNull()
    expect(base.members.map(m => m.id)).toEqual([1, 2])
    expect(submit.pendingCount.value).toBe(0)
  })

  it('切换族谱后基线跟着换，不会拿上一棵树的基线算 diff', () => {
    const OTHER = 'tree-2'
    seedTree([{ id: 1, name: '甲' }])
    localStorage.setItem(
      `zu_pu_tree_${OTHER}`,
      JSON.stringify({ members: [{ id: 9, name: '戊' }], relationships: [], titleAliases: {} }),
    )
    localStorage.setItem(`zu_pu_cloud_ts_${OTHER}`, CLOUD_TS)
    svc.getLocalCloudTs.mockImplementation(id => localStorage.getItem(`zu_pu_cloud_ts_${id}`))

    setActivePinia(createPinia())
    const tree = useTreeStore()
    // ChangeStatusBar 用的是 computed/ref 形式的 treeId，切树时同一个实例要跟着变
    const activeId = ref(TREE_ID)
    const submit = useChangeSubmit(activeId)

    tree.loadTree(TREE_ID)
    submit.ensureBase()
    expect(submit.pendingCount.value).toBe(0)

    // 切到另一棵树：若不重载基线，这棵树的 1 个成员会被算成新增
    activeId.value = OTHER
    tree.loadTree(OTHER)
    submit.syncToCurrentTree()
    expect(submit.base.value).toBeNull()          // 新树还没有基线
    expect(submit.pendingCount.value).toBe(0)     // 未建基线时不算任何改动

    const base = submit.ensureBase()
    expect(base.members.map(m => m.id)).toEqual([9])
    expect(submit.pendingCount.value).toBe(0)
  })
})

describe('useChangeSubmit · 状态机', () => {
  it('已对齐且无改动 → synced', () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    expect(submit.status.value).toBe(CHANGE_STATUS.SYNCED)
  })

  it('有未交改动 → dirty', () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })
    expect(submit.status.value).toBe(CHANGE_STATUS.DIRTY)
  })

  it('云端内容已变（指纹不同）→ stale，提交置灰并给出原因', () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })
    // 指纹变了 = 云端内容真的被改过，这才是「陈旧」的正确判据
    submit.cloudHash.value = 'h-changed'

    expect(submit.isStale.value).toBe(true)
    expect(submit.status.value).toBe(CHANGE_STATUS.STALE)
    expect(submit.canSubmit.value).toBe(false)
    expect(submit.submitBlockedReason.value).toBe('云端已更新，请先合并')
  })

  /**
   * 回归：时间戳前进但内容没变，不算陈旧。
   * 旧实现只比时间戳，而 loadTree 触发的自动 push 会让时间戳在无人编辑时前进，
   * 结果一切包都显示「基于旧版本」。
   */
  it('时间戳前进但内容指纹未变 → 不算陈旧', () => {
    seedTree()
    const { tree, submit } = setup({ cloudTs: '2026-12-16T00:00:00.000000+00:00' })
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })
    // 时间戳变了，指纹没变
    submit.cloudUpdatedAt.value = '2026-12-16T00:00:00.000000+00:00'

    expect(submit.isStale.value).toBe(false)
    expect(submit.status.value).toBe(CHANGE_STATUS.DIRTY)
  })

  it('有被拒绝的包 → rejected 优先于 dirty', () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    submit.rejectedCount.value = 2
    expect(submit.status.value).toBe(CHANGE_STATUS.REJECTED)
  })

  it('打开我的提交后已读的拒绝不再计入状态条', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    api.listChanges.mockResolvedValue({
      submissions: [{ id: 'r1', status: 'rejected', total: 1 }],
      contentHash: CLOUD_HASH,
    })
    await submit.refresh()
    expect(submit.rejectedCount.value).toBe(1)
    expect(submit.status.value).toBe(CHANGE_STATUS.REJECTED)

    submit.acknowledgeRejected([{ id: 'r1', status: 'rejected' }])
    expect(submit.rejectedCount.value).toBe(0)

    await submit.refresh()
    expect(submit.rejectedCount.value).toBe(0)
    expect(submit.status.value).toBe(CHANGE_STATUS.SYNCED)
  })

  /**
   * 提交后本机 diff 清零，但改动并没有生效（还躺在 owner 那里等审合）。
   * 此时显示「与云端一致」会让用户以为已经改好了 —— 必须显示待合。
   */
  it('提交成功、无新改动但有包在等审合 → submitted（不是 synced）', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })

    await submit.submit()

    expect(submit.pendingCount.value).toBe(0)   // 本机已无未交改动
    expect(submit.awaitingCount.value).toBe(1)  // 但那一条还在等审合
    expect(submit.status.value).toBe(CHANGE_STATUS.SUBMITTED)
  })

  it('超过 500 条时分成多包提交，并推进基线', async () => {
    const members = Array.from({ length: 501 }, (_, i) => ({ id: i + 1, name: `人${i + 1}` }))
    seedTree([])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members = members

    const result = await submit.submit()

    expect(api.submitChanges).toHaveBeenCalledTimes(2)
    expect(api.submitChanges.mock.calls[0][0].items).toHaveLength(500)
    expect(api.submitChanges.mock.calls[1][0].items).toHaveLength(1)
    expect(result.batchCount).toBe(2)
    expect(submit.pendingCount.value).toBe(0)
    expect(submit.awaitingCount.value).toBe(501)
  })

  it('refresh 从 editor 的 submissions 汇总待合条数（仅 pending 包）', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()

    api.listChanges.mockResolvedValue({
      submissions: [
        { id: 's1', status: 'pending', total: 3 },
        { id: 's2', status: 'pending', total: 3 },
        // 已结案包不该算进「等审合」
        { id: 's3', status: 'accepted', total: 9 },
      ],
    })

    await submit.refresh()
    expect(submit.awaitingCount.value).toBe(6)
    expect(submit.status.value).toBe(CHANGE_STATUS.SUBMITTED)
  })

  it('待合的包被审完之后回到 synced', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()

    api.listChanges.mockResolvedValue({
      submissions: [
        { id: 's1', status: 'accepted', counts: { pending: 0, conflict: 0, accepted: 2, rejected: 0 } },
      ],
    })
    await submit.refresh()

    expect(submit.awaitingCount.value).toBe(0)
    expect(submit.status.value).toBe(CHANGE_STATUS.SYNCED)
  })

  it('owner 本机尚未上云时 TREE_NOT_FOUND 不当查询失败', async () => {
    seedTree()
    const { tree, submit } = setup({ localTs: null, cloudTs: null })
    tree.loadTree(TREE_ID)
    svc.getCloudUpdatedAt.mockResolvedValue(null)
    api.listChanges.mockRejectedValue(new ChangeSubmitError('TREE_NOT_FOUND'))

    await submit.refresh()

    expect(submit.lastError.value).toBeNull()
    expect(submit.awaitingCount.value).toBe(0)
    expect(submit.rejectedCount.value).toBe(0)
  })

  it('owner 已有云端时间戳时 TREE_NOT_FOUND 仍是查询失败', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    api.listChanges.mockRejectedValue(new ChangeSubmitError('TREE_NOT_FOUND'))

    await submit.refresh()

    expect(submit.lastError.value).toMatchObject({ code: 'TREE_NOT_FOUND' })
  })

  it('editor 收到 TREE_NOT_FOUND 仍是查询失败', async () => {
    seedTree()
    const { tree, submit } = setup({ localTs: null, cloudTs: null })
    tree.loadTree(TREE_ID)
    const list = useTreeListStore()
    list.trees.push({ id: TREE_ID, name: '共享谱', myRole: 'editor' })
    list.activeTreeId = TREE_ID
    svc.getCloudUpdatedAt.mockResolvedValue(null)
    api.listChanges.mockRejectedValue(new ChangeSubmitError('TREE_NOT_FOUND'))

    await submit.refresh()

    expect(submit.lastError.value).toMatchObject({ code: 'TREE_NOT_FOUND' })
  })
})

describe('useChangeSubmit · 提交', () => {
  it('时间戳字符串原样传给服务端', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })

    await submit.submit()

    expect(api.submitChanges).toHaveBeenCalledTimes(1)
    expect(api.submitChanges.mock.calls[0][0].basedOnUpdatedAt).toBe(CLOUD_TS)
  })

  it('提交成功后基线推进：已交内容不再出现在下次 diff', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })

    expect(submit.pendingCount.value).toBe(1)
    await submit.submit()

    // 基线 = 提交后的整树，云端版本号不变
    expect(submit.pendingCount.value).toBe(0)
    const base = getSubmittedBase(TREE_ID)
    expect(base.cloudUpdatedAt).toBe(CLOUD_TS)
    expect(base.members.map(m => m.id)).toEqual([2])
  })

  it('提交后再编辑，新 diff 只含新编辑', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })
    await submit.submit()

    tree.members.push({ id: 3, name: '丙' })
    expect(submit.pendingCount.value).toBe(1)
    expect(submit.pendingItems.value[0].targetMemberId).toBe(3)
  })

  it('没有改动时不允许提交，且不发请求', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()

    await expect(submit.submit()).rejects.toThrow('暂无改动')
    expect(api.submitChanges).not.toHaveBeenCalled()
  })

  it('没有基线时提示先同步', async () => {
    seedTree()
    const { tree, submit } = setup({ localTs: null })
    tree.loadTree(TREE_ID)

    await expect(submit.submit()).rejects.toThrow('还未拉取过云端版本')
    expect(api.submitChanges).not.toHaveBeenCalled()
  })

  it('服务端拒绝时基线不推进（可重试）', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })
    api.submitChanges.mockRejectedValue(new Error('云端已更新，请先合并再提交'))

    await expect(submit.submit()).rejects.toThrow('云端已更新')
    expect(submit.pendingCount.value).toBe(1)
  })
})

describe('useChangeSubmit · 提交前校验', () => {
  it('有 error 时阻断提交，不发请求', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    // 空姓名 → N1（error）
    tree.members.push({ id: 2, name: '' })

    await expect(submit.submit()).rejects.toThrow('成员姓名为空')
    expect(api.submitChanges).not.toHaveBeenCalled()
    // 校验结果留给 UI 展示
    expect(submit.validationIssues.value.errors[0].code).toBe('N1')
  })

  it('只有 warning 时放行（生日缺失 / 孤立成员都不拦）', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })  // 无生日 W4、无关系 W1

    await submit.submit()

    expect(api.submitChanges).toHaveBeenCalledTimes(1)
    expect(submit.validationIssues.value.errors).toEqual([])
    expect(submit.validationIssues.value.warnings.length).toBeGreaterThan(0)
  })

  it('残留错误的不完整关系阻断提交（R0 端点不存在）', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.relationships.push({ id: 'r1', memberId: 1, relatedId: 99, relationType: 'child' })

    await expect(submit.submit()).rejects.toThrow('关系引用了不存在的成员')
    expect(api.submitChanges).not.toHaveBeenCalled()
  })

  it('校验传入了族谱的婚姻制度（E1 一夫一妻生效）', async () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    // 挂一棵「严格一夫一妻」的族谱元数据
    const list = useTreeListStore()
    list.trees.push({ id: TREE_ID, name: '甲谱', marriagePolicy: 'monogamy' })
    list.activeTreeId = TREE_ID

    tree.members.push({ id: 1, name: '甲' }, { id: 2, name: '乙' }, { id: 3, name: '丙' })
    tree.relationships.push(
      { id: 'r1', memberId: 1, relatedId: 2, relationType: 'spouse' },
      { id: 'r2', memberId: 1, relatedId: 3, relationType: 'spouse' },
    )

    await expect(submit.submit()).rejects.toThrow('段存续婚姻')
    expect(api.submitChanges).not.toHaveBeenCalled()
  })
})

describe('useChangeSubmit · 基线替换', () => {
  it('拉取正式版后基线整体替换为云端快照', () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })

    // 合并完成后：本机 = 云端 + 保留的我的改动，基线 = 云端
    submit.adoptCloudAsBase(
      { members: [{ id: 1, name: '甲' }], relationships: [], titleAliases: {} },
      '2027-01-01T00:00:00.000000+00:00',
    )

    // 基线换成云端快照后，我保留的那条改动仍算「未提交」（diff 相对新基线）
    expect(submit.base.value.cloudUpdatedAt).toBe('2027-01-01T00:00:00.000000+00:00')
    expect(submit.pendingCount.value).toBe(1)
    expect(submit.pendingItems.value[0].targetMemberId).toBe(2)
  })

  it('本机与云端一致时，替换基线后 diff 清空', () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 2, name: '乙' })
    expect(submit.pendingCount.value).toBe(1)

    const cloudGraph = {
      members: JSON.parse(JSON.stringify(tree.members)),
      relationships: [],
      titleAliases: {},
    }
    submit.adoptCloudAsBase(cloudGraph, '2027-01-01T00:00:00.000000+00:00')
    expect(submit.pendingCount.value).toBe(0)
  })

  it('无本地改动时 pullCleanCloud：覆盖本机、替换基线，不再 stale / 待提交', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    // 模拟云端已前进（owner 同步了别人的合并），本机仍是旧内容
    const NEW_TS = '2027-01-01T00:00:00.000000+00:00'
    const NEW_HASH = 'h-after-publish'
    svc.pullTree.mockResolvedValue({
      members: [
        { id: 1, name: '甲' },
        { id: 2, name: '乙（他人提交）' },
      ],
      relationships: [],
      titleAliases: {},
      updatedAt: NEW_TS,
      contentHash: NEW_HASH,
    })

    expect(submit.pendingCount.value).toBe(0)
    await submit.pullCleanCloud()

    expect(tree.members.map(m => m.id)).toEqual([1, 2])
    expect(submit.pendingCount.value).toBe(0)
    expect(submit.isStale.value).toBe(false)
    expect(submit.base.value.cloudUpdatedAt).toBe(NEW_TS)
    expect(submit.base.value.cloudHash).toBe(NEW_HASH)
    expect(svc.setLocalCloudTs).toHaveBeenCalledWith(TREE_ID, NEW_TS)
  })

  it('有未交改动时禁止 pullCleanCloud，应走三方合并', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    tree.members.push({ id: 9, name: '我的改动' })

    await expect(submit.pullCleanCloud()).rejects.toMatchObject({ code: 'INVALID_PARAMS' })
    expect(svc.pullTree).not.toHaveBeenCalled()
  })

  /**
   * 回归（不变量保护）：pullCleanCloud 是整树覆盖本机。
   * 本机「已接受、待同步」的内容会被云端冲掉，清单必须一起作废，
   * 否则下次同步会把包标成 accepted，而正式版里并没有那些内容。
   */
  it('pullCleanCloud 整树覆盖时必须清空本机已处理清单', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()
    addAcceptedSubmissions(TREE_ID, ['sub-a'])
    addRejectedSubmissions(TREE_ID, [{ id: 'sub-b', note: '不合规' }])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual(['sub-a'])

    svc.pullTree.mockResolvedValue({
      members: [{ id: 1, name: '甲' }],
      relationships: [],
      titleAliases: {},
      updatedAt: '2027-01-01T00:00:00.000000+00:00',
      contentHash: 'h2',
    })

    await submit.pullCleanCloud()

    expect(getAcceptedSubmissions(TREE_ID)).toEqual([])
    expect(getRejectedSubmissions(TREE_ID)).toEqual([])
  })

  it('离开协作时清掉基线', () => {
    seedTree()
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()

    submit.resetBase()
    expect(submit.base.value).toBeNull()
    expect(getSubmittedBase(TREE_ID)).toBeNull()
  })

  it('树已从本机删除后，进行中的 refresh 不得把云端指纹写回', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    const list = useTreeListStore()
    list.trees.push({ id: TREE_ID, name: '谱', myRole: 'owner', ownerUserId: 'u1' })
    tree.loadTree(TREE_ID)

    let resolveList
    api.listChanges.mockImplementation(
      () => new Promise((resolve) => {
        resolveList = resolve
      }),
    )

    const pending = submit.refresh()
    for (let i = 0; i < 10 && typeof resolveList !== 'function'; i++) {
      await Promise.resolve()
    }
    expect(typeof resolveList).toBe('function')
    list.deleteTree(TREE_ID)
    resolveList({ submissions: [], contentHash: CLOUD_HASH })
    await pending

    expect(svc.setLocalCloudHash).not.toHaveBeenCalled()
  })
})

describe('useChangeSubmit · 我的提交列表（editor 已读标记用）', () => {
  /**
   * §10.3：状态条打开「我的提交」时要按真实拒绝包标记已读。
   * owner 的列表在 useChangeReview，editor 的只有 useChangeSubmit 查到过；
   * 不暴露出来就只能按空数组标记，提示 20 秒后又回来。
   */
  it('refresh 后暴露本次查到的 submissions', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()

    const rejected = { id: 's9', status: 'rejected', total: 1, items: [] }
    api.listChanges.mockResolvedValue({
      submissions: [rejected],
      contentHash: CLOUD_HASH,
    })

    await submit.refresh()

    expect(submit.mySubmissions.value).toEqual([rejected])
    expect(submit.rejectedCount.value).toBe(1)

    // 标记已读之后计数归零（下次轮询不会再提示）
    submit.acknowledgeRejected(submit.mySubmissions.value)
    expect(submit.rejectedCount.value).toBe(0)

    await submit.refresh()
    expect(submit.rejectedCount.value).toBe(0)
  })

  /**
   * 打开抽屉那一刻可能还没跑过轮询，或刚提交完包才变 rejected：
   * 此时 ref 快照是空的 / 旧的。标记前必须先按云端刷一次，否则等于没记。
   */
  it('acknowledgeRejectedFresh 先刷新再标记，旧快照也能正确已读', async () => {
    seedTree([{ id: 1, name: '甲' }])
    const { tree, submit } = setup()
    tree.loadTree(TREE_ID)
    submit.ensureBase()

    // 首次查询：没有任何提交 → 快照为空
    api.listChanges.mockResolvedValue({ submissions: [], contentHash: CLOUD_HASH })
    await submit.refresh()
    expect(submit.mySubmissions.value).toEqual([])

    // 打开抽屉这一刻云端才显示有拒绝包
    const rejected = { id: 's9', status: 'rejected', total: 1, items: [] }
    api.listChanges.mockResolvedValue({
      submissions: [rejected],
      contentHash: CLOUD_HASH,
    })

    await submit.acknowledgeRejectedFresh()

    expect(submit.rejectedCount.value).toBe(0)
    expect(JSON.parse(localStorage.getItem(`zu_pu_rejected_seen_${TREE_ID}`))).toEqual(['s9'])

    // 下一轮轮询不该再提示
    await submit.refresh()
    expect(submit.rejectedCount.value).toBe(0)
  })
})
