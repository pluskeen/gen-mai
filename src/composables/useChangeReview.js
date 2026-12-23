/**
 * useChangeReview.js
 * owner 侧：拉取待审合变更包 → 整包写入本地 → 发布到云端。
 *
 *   pending     待合并
 *   accepted    已接受（内容已写入 owner 本地）
 *   rejected    已拒绝
 *   已发布      accepted && resolved_at < trees.updated_at（时间推导，不单独存）
 *   待发布      accepted && resolved_at > trees.updated_at
 *
 * 接受 = applySelection（写本地）+ resolveAll(accept)
 * 发布 = publish（push_tree；resolvingSubmissionIds 豁免闸门）
 * resolveAll 失败 → 回滚本地；push 失败不回滚（仍是待发布，可重试）。
 */
import { computed, ref, watch } from 'vue'
import { applyItems, detectConflicts, planClosure } from '../services/changeApply'
import { materializeGraph } from '../services/changeMaterialize'
import {
  canMergeSubmission,
  isPublished,
  sortSubmissionsAsc,
  unresolvedOpenSubmissionIds,
} from '../services/changeReviewOrder'
import { listAllChanges } from '../services/changeList'
import {
  ChangeSubmitError,
  isOwnerUnuploadedTreeNotFound,
  resolveAllChanges,
} from '../services/changeSubmit'
import { getLocalCloudTs } from '../services/syncService'
import { useChangeReviewStore } from '../stores/changeReviewStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useTreeStore } from '../stores/treeStore'

/** 与 UI / Edge ORDER_LOCKED 同一句 */
const ORDER_LOCKED_REASON = '需先合并该协作者更早的提交'

/** 发布闸门未通过：服务端 GM425 的同一句 */
const PUBLISH_QUEUE_REASON = '请先处理完所有提交'

export function useChangeReview(treeIdRef) {
  const treeStore = useTreeStore()
  const treeListStore = useTreeListStore()
  const reviewStore = useChangeReviewStore()

  /**
   * [{ authorId, authorName, authorActive, submissions: [...] }]
   * authorActive=false 表示该作者已离开/被移出协作，历史包仍在。
   */
  const groups           = ref([])
  /** owner | editor | null（来自 tree-changes，决定本面板是审合还是只读） */
  const role             = ref(null)
  const updatedAt        = ref(null)
  const loading          = ref(false)
  const publishing       = ref(false)
  const lastError        = ref(null)

  /** 只有 owner 能审合；editor 打开同一面板时是只读的「我的提交」 */
  const canReview = computed(() => role.value === 'owner')

  function treeId() {
    const raw = treeIdRef
    if (typeof raw === 'function') return raw()
    if (raw && typeof raw === 'object' && 'value' in raw) return raw.value
    return raw
  }

  /** 切树时清掉本实例的列表缓存 */
  watch(
    () => treeId(),
    (next, prev) => {
      if (next === prev) return
      groups.value = []
      role.value = null
      updatedAt.value = null
      lastError.value = null
    },
    { flush: 'sync' },
  )

  function snapshotLocal() {
    return {
      members:       JSON.parse(JSON.stringify(treeStore.members)),
      relationships: JSON.parse(JSON.stringify(treeStore.relationships)),
      titleAliases:  { ...treeStore.titleAliases },
    }
  }

  function restoreLocal(snapshot) {
    // 回滚同样不是用户编辑：只落盘，不触发自动 push
    treeStore.programmaticLoad = true
    treeStore.members = JSON.parse(JSON.stringify(snapshot.members))
    treeStore.relationships = JSON.parse(JSON.stringify(snapshot.relationships))
    treeStore.titleAliases = { ...snapshot.titleAliases }
  }

  const allSubmissions = computed(() =>
    groups.value.flatMap(g => g.submissions ?? []),
  )

  /** 待审合条目总数（仍 pending 的包），用于顶栏徽标 */
  const pendingTotal = computed(() =>
    allSubmissions.value
      .filter(s => s.status === 'pending')
      .reduce((sum, sub) => sum + (sub.total ?? sub.items?.length ?? 0), 0),
  )

  const hasPending = computed(() => pendingTotal.value > 0)

  /** 已接受、但还没发布（内容在本地，云端还没有） */
  const unpublished = computed(() =>
    allSubmissions.value.filter(s => s.status === 'accepted' && !isPublished(s, updatedAt.value)),
  )

  /**
   * 待物化的包：已接受未发布。
   * 这些内容在 owner 的另一台设备上，本机需要重放才能看到（§11.4 ③）。
   */
  const pendingMaterialize = computed(() => unpublished.value)

  const hasPendingMaterialize = computed(() => pendingMaterialize.value.length > 0)

  const unpublishedCount = computed(() =>
    unpublished.value.reduce((sum, s) => sum + (s.total ?? s.items?.length ?? 0), 0),
  )

  const hasUnpublished = computed(() => unpublished.value.length > 0)

  const publishedCount = computed(() =>
    allSubmissions.value.filter(s => isPublished(s, updatedAt.value)).length,
  )

  /** 开放但尚未接受的包（§1.1 A / §7）——此时不允许推进正式版 */
  const unresolvedOpenIds = computed(() =>
    unresolvedOpenSubmissionIds(groups.value, []),
  )

  const hasUnresolvedOpen = computed(() => unresolvedOpenIds.value.length > 0)

  /** 有待发布写入、且无未处理开放包时才可「立即发布」 */
  const canPublishNow = computed(() => hasUnpublished.value && !hasUnresolvedOpen.value)

  async function refresh() {
    const id = treeId()
    if (!id) return
    loading.value = true
    lastError.value = null
    try {
      // 跟 nextCursor 拉完全部页；审合顺序依赖列表完整度
      const data = await listAllChanges({ treeId: id })
      role.value = data?.role ?? null
      // tree-changes 按角色返回两种形状：
      //   owner  → { groups: [{ authorId, authorName, submissions }] }
      //   editor → { submissions: [...] }（只有自己的，故作者名可省略）
      const list = Array.isArray(data?.submissions)
        ? [{ authorId: null, authorName: '', submissions: data.submissions }]
        : (data?.groups ?? [])
      // 组内按提交时间正序（服务端 owner 已正序；此处再排一次，兼容旧响应）
      groups.value = list
        .map(g => ({ ...g, submissions: sortSubmissionsAsc(g.submissions ?? []) }))
        .filter(g => g.submissions.length > 0)
      updatedAt.value = data?.updatedAt ?? null
    } catch (e) {
      const tree = treeListStore.trees.find(t => t.id === id)
      if (isOwnerUnuploadedTreeNotFound(e, {
        myRole: tree?.myRole,
        localCloudTs: getLocalCloudTs(id),
      })) {
        role.value = 'owner'
        groups.value = []
        updatedAt.value = null
        return
      }
      // 查询失败时不能沿用旧的 updatedAt：那会让「已发布 / 待发布」的推导
      // 拿着过期版本号得出错误结论。
      lastError.value = e
      groups.value = []
      updatedAt.value = null
    } finally {
      loading.value = false
    }
  }

  /**
   * 跨设备物化（§11.4 ③）：把「已接受但未发布」的包补写进本机。
   *
   * 何时需要：换设备 / 换浏览器后拉取云端版本，云端只有已发布的内容，
   * 而 ``accepted && resolved_at > updated_at`` 的包内容只在 owner 的另一台
   * 设备上。不物化会导致两台设备看到的树不一致。
   *
   * 幂等：已应用过的包重放会全部落到 skipped，不会报冲突（§11.5）。
   * 不静默覆盖：真的冲突就跳过并报告，留给 owner 决定。
   *
   * 写回使用「程序性装载」标记：这不是用户编辑，
   * 不能因此触发自动 push（否则等于绕过发布闸门把内容推上云）。
   *
   * @returns {Promise<{ ok: boolean, applied: object[], skipped: object[] }>}
   */
  async function materializeLocal({ commit = true } = {}) {
    const id = treeId()
    if (!id) return { ok: false, applied: [], skipped: [] }

    // 只看已接受且未发布的包；已发布的内容云端版本里已经有了
    if (!hasPendingMaterialize.value) return { ok: true, applied: [], skipped: [] }

    const base = snapshotLocal()
    const { graph, applied, skipped } = materializeGraph(base, pendingMaterialize.value)

    if (!commit) return { ok: true, applied, skipped }
    // 幂等重放（全部落在 skipped）时树没有实际变化，不要无谓重写：
    // 否则每次 refresh 都会替换引用，触发 watcher 与画布重排。
    const changed = applied.some(a => (a.appliedIds ?? []).length > 0)
    if (!changed) return { ok: true, applied, skipped }

    // 标记为程序性装载：watcher 只落本地盘，不推云端
    treeStore.programmaticLoad = true
    treeStore.members = graph.members
    treeStore.relationships = graph.relationships
    treeStore.titleAliases = { ...graph.titleAliases }
    treeStore.saveTree(id)

    return { ok: true, applied, skipped }
  }

  /**
   * 写入前的全部门槛与预演：对齐 → 同作者顺序 → 闭包 → 冲突。
   * 不写任何数据，接受（applySelection）与预览（useChangePreview）共用，
   * 避免两条路径的门槛口径分叉。
   *
   * @returns {Promise<
   *   { ok: true, before: object, planned: object[], implied: object[] } |
   *   { ok: false, reason: string, blocked?: any[], implied?: any[], conflicts?: any[] }
   * >}
   */
  async function planSelection({ submissionId, items, selectedIds }) {
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }

    // 0. 对齐检查：本地必须已是云端最新正式版。
    //    落后时若照常写入，push 会把其他设备的改动整树回退掉。
    if (!updatedAt.value) await refresh()
    if (!updatedAt.value) {
      return { ok: false, reason: '读取不到云端版本，请先同步' }
    }
    if (getLocalCloudTs(id) !== updatedAt.value) {
      return { ok: false, reason: '本地版本落后，请先拉取云端最新版本' }
    }

    // 同作者顺序：仅最早开放包可写入（与 Dialog / Edge ORDER_LOCKED 同口径）
    const order = await ensureCanMerge(submissionId)
    if (!order.ok) return order

    const ids = selectedIds?.length
      ? selectedIds
      : (items ?? []).map(it => it.id)
    if (!ids.length) return { ok: false, reason: '没有可应用的条目' }

    // 依赖闭包 + 冲突预判（都在写入前完成）；整包要求所选条目全部可写
    const before = snapshotLocal()
    const { planIds, implied, blocked } = planClosure({ items, selectedIds: ids, graph: before })
    const missing = ids.filter(itemId => !planIds.includes(itemId))
    if (missing.length) {
      const hit = blocked.find(b => missing.includes(b.itemId))
      return {
        ok: false,
        reason: hit?.reason ?? '本包存在无法一并应用的条目，请整包拒绝或先处理依赖',
        blocked,
        implied,
      }
    }
    if (planIds.length === 0) {
      return { ok: false, reason: blocked[0]?.reason ?? '没有可应用的条目', blocked, implied }
    }

    const planned = items.filter(it => planIds.includes(it.id))
    const conflicted = detectConflicts(planned, before)
    if (conflicted.length > 0) {
      return {
        ok: false,
        reason: '本包在正式版中已有改动冲突，请先同步或整包拒绝',
        conflicts: conflicted,
        blocked,
        implied,
      }
    }

    return { ok: true, before, planned, implied, blocked }
  }

  /**
   * 同作者仅最早开放包可操作。groups 未装载时先 refresh。
   * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
   */
  async function ensureCanMerge(submissionId) {
    if (!submissionId) return { ok: false, reason: '缺少提交' }
    if (!groups.value.length) await refresh()
    let resolved = groups.value.find(g =>
      (g.submissions ?? []).some(s => s.id === submissionId),
    )
    if (!resolved) {
      await refresh()
      resolved = groups.value.find(g =>
        (g.submissions ?? []).some(s => s.id === submissionId),
      )
    }
    if (!resolved) return { ok: false, reason: '找不到该提交，请刷新后重试' }

    const target = resolved.submissions.find(s => s.id === submissionId)
    // 已结案的包不能重复接受
    if (target && target.status !== 'pending') {
      return { ok: false, reason: '该提交已处理，请刷新查看' }
    }
    if (!canMergeSubmission(resolved.submissions, submissionId)) {
      return { ok: false, reason: ORDER_LOCKED_REASON }
    }
    return { ok: true }
  }

  /**
   * 接受整包：先写本地，再把状态写到服务端。
   *
   * 顺序不可颠倒：
   *   · 先 apply（本地生效）→ 再 resolveAll（状态记 accepted）
   *   · resolveAll 失败 → 回滚本地，避免「本地有内容但服务端不知道」
   *
   * @param {object} params
   * @param {string} params.submissionId
   * @param {object[]} params.items 该包全部条目
   * @param {Array<string|number>} [params.selectedIds]
   * @param {(graph: object) => { errors: any[] }} [params.validate]
   * @returns {Promise<{ ok: boolean, appliedIds?: any[], reason?: string }>}
   */
  async function applySelection({ submissionId, items, selectedIds, validate }) {
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }

    const plan = await planSelection({ submissionId, items, selectedIds })
    if (!plan.ok) return plan

    const { before, planned, implied, blocked } = plan
    const result = applyItems(before, planned, { implied })

    if (typeof validate === 'function') {
      const { errors } = validate(result.graph) ?? { errors: [] }
      if (errors?.length) {
        return {
          ok: false,
          reason: `数据校验未通过：${errors[0]?.message ?? '存在结构问题'}`,
          conflicts: result.conflicts,
          blocked,
          implied,
        }
      }
    }

    // 写入本地。接受不是画布编辑：只落盘，不走防抖自动 push。
    // 否则会立刻撞上发布闸门（仍有 pending / 已接受待发布），弹出
    // 「请先处理完所有提交」；内容应等「立即发布」才上云。
    treeStore.programmaticLoad = true
    treeStore.members = result.graph.members
    treeStore.relationships = result.graph.relationships
    treeStore.titleAliases = { ...result.graph.titleAliases }

    // 状态落库。失败则回滚本地，保持「服务端状态 = 本地内容」一致。
    try {
      await resolveAllChanges({ submissionId, decision: 'accept' })
    } catch (e) {
      restoreLocal(before)
      lastError.value = e
      return { ok: false, reason: e?.message ?? '接受失败，已还原本地' }
    }

    await refresh()
    // 队列未清空前常规 push 必被拒：记闸门，避免后续画布编辑再去撞墙
    reviewStore.markGateVerified(id, {
      blocked: hasUnresolvedOpen.value || hasUnpublished.value,
      openCount: unresolvedOpenIds.value.length,
    })
    return {
      ok: true,
      appliedIds: result.applied.map(it => it.id),
      conflicts: result.conflicts,
      blocked,
      implied,
    }
  }

  /**
   * 发布：把本地正式树推到云端。状态已是 accepted，push 成功即「已发布」。
   *
   * `publish` 的签名是 (treeId, options)：本地树已经在 applySelection 里改好，
   * 发布方（useCloudSync.publishTree）直接读 store 推送。
   * options.resolvingSubmissionIds 让服务端豁免这些包 —— 发布闸门把
   * pending 与尚未发布的 accepted 都算作未结案（§4.5），不传就会被自己挡住。
   *
   * @param {(treeId: string, options?: { resolvingSubmissionIds?: string[] }) => Promise<{ updatedAt: string } | null>} publish
   * @returns {Promise<{ ok: boolean, count?: number, reason?: string }>}
   */
  async function publishPending(publish) {
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }
    // 发布前刷新，拿到最新的待发布包与队列状态
    await refresh()
    if (lastError.value) {
      return { ok: false, reason: lastError.value?.message ?? '无法确认待审队列，请稍后重试' }
    }
    if (!unpublished.value.length) {
      return { ok: false, reason: '没有待发布的变更' }
    }
    if (hasUnresolvedOpen.value) {
      return { ok: false, reason: PUBLISH_QUEUE_REASON }
    }
    if (!isAligned()) {
      return { ok: false, reason: '本机尚未对齐云端，请先同步后再发布' }
    }
    const materialized = await materializeLocal()
    if (materialized?.skipped?.length) {
      return { ok: false, reason: '有已接受的变更尚未写入本机，请先同步或处理冲突后再发布' }
    }

    const entries = unpublished.value
    const count = entries.reduce((sum, s) => sum + (s.total ?? s.items?.length ?? 0), 0)
    publishing.value = true
    lastError.value = null
    try {
      // 闸门把 pending 与待发布 accepted 都算未结案：这两类都要豁免，
      // 否则「接受后发布」会被自己的 accepted 包挡住。
      const resolvingSubmissionIds = [
        ...entries.map(e => e.id),
        ...allSubmissions.value.filter(s => s.status === 'pending').map(s => s.id),
      ]
      const pushed = await publish(id, { resolvingSubmissionIds })
      if (!pushed?.updatedAt) {
        // 发布被取消（破坏性收缩拦截）或失败。本地内容与状态都保留，
        // 仍是「待发布」，重试即可 —— 不需要回滚。
        return { ok: false, reason: '发布未完成，改动仍在本地，可重试' }
      }
      await refresh()
      return { ok: true, count }
    } catch (e) {
      lastError.value = e
      return { ok: false, reason: e?.message ?? '发布失败，改动仍在本地' }
    } finally {
      publishing.value = false
    }
  }

  /** 整包拒绝（同样受同作者时间正序约束） */
  async function rejectAll({ submissionId, note }) {
    const order = await ensureCanMerge(submissionId)
    if (!order.ok) return order
    try {
      await resolveAllChanges({ submissionId, decision: 'reject', note })
      await refresh()
      return { ok: true }
    } catch (e) {
      lastError.value = e
      return { ok: false, reason: e?.message ?? '拒绝失败' }
    }
  }

  /** 是否与云端正式版对齐（时间戳字符串比较） */
  function isAligned() {
    const id = treeId()
    if (!id) return false
    if (!updatedAt.value) return false
    return getLocalCloudTs(id) === updatedAt.value
  }

  return {
    groups,
    role,
    canReview,
    updatedAt,
    loading,
    publishing,
    lastError,
    pendingTotal,
    hasPending,
    unpublishedCount,
    hasUnpublished,
    unpublished,
    pendingMaterialize,
    hasPendingMaterialize,
    publishedCount,
    hasUnresolvedOpen,
    canPublishNow,
    refresh,
    isAligned,
    planSelection,
    snapshotLocal,
    restoreLocal,
    applySelection,
    materializeLocal,
    publishPending,
    rejectAll,
  }
}

export { PUBLISH_QUEUE_REASON, ORDER_LOCKED_REASON, ChangeSubmitError }
