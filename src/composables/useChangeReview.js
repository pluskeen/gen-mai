/**
 * useChangeReview.js
 * owner 侧：拉取待审合变更包 → 整包写入本机正式副本 → 发布 → 记账。
 *
 * 两阶段：
 *   阶段一「写入本机」  applySelection：整包应用（含依赖闭包）到本机树，不推送
 *   阶段二「立即发布」  publishPending：push_tree 成功后，才把对应包记为 accepted
 *
 * 审合粒度：整包，不可勾选单条。同作者多次提交须按时间正序处理（见 changeReviewOrder）。
 *
 * 为什么必须分两步而不是一步做完：
 *   - 记账（resolveAll）要求 appliedUpdatedAt 等于云端 trees.updated_at，
 *     只有 push 成功才能拿到；先记账再推送会出现「列表已接受、云端没变」。
 *   - 分开后 owner 可以连续处理多个变更包，最后一次发布，减少无意义的整树推送。
 *
 * 回滚：第一次写入本机前拍快照，发布失败（GM409 / 22023 / 用户取消）时整批回滚，
 * 云端零改动、item 保持 pending。
 *
 * 确认失败（push 已成功）：不回滚本机；保留失败包与 publishedAt，按钮改为「确认接受」
 * （只调 resolveAll，不再 push）。见 §7 步骤 9 / §10.5。
 *
 * 未发布清单挂在 changeReviewStore：状态条与审合抽屉各自调用本 composable，
 * 必须共用同一份 pendingResolutions，避免两处提示不一致。
 */
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { applyItems, detectConflicts, planClosure } from '../services/changeApply'
import {
  canMergeSubmission,
  isOpenItem,
  isOpenSubmission,
  PUBLISH_QUEUE_REASON,
  sortSubmissionsAsc,
  unresolvedOpenSubmissionIds,
} from '../services/changeReviewOrder'
import {
  ChangeSubmitError,
  listChanges,
  resolveAllChanges,
} from '../services/changeSubmit'
import { getLocalCloudTs } from '../services/syncService'
import { useChangeReviewStore } from '../stores/changeReviewStore'
import { useTreeStore } from '../stores/treeStore'

/** 与 UI / Edge ORDER_LOCKED 同一句 */
const ORDER_LOCKED_REASON = '需先合并该协作者更早的提交'

/** 与 UI 文案一致：push 成功后仍有条目的接受未落库 */
const RECORD_RETRY_REASON = '已发布到云端，但部分提交未确认接受，请点击「确认接受」'

/** 补确认前发现云端已被推进：旧 appliedUpdatedAt 注定 NOT_PUBLISHED，只能回列表重处理 */
const CLOUD_MOVED_REASON = '云端已被更新，本次确认已放弃；请刷新后重新处理该提交'

export function useChangeReview(treeIdRef) {
  const treeStore = useTreeStore()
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

  /** 本实例绑定树上的待发布清单（store 共享；其它树视为空） */
  const pendingResolutions = computed(() => reviewStore.pendingResolutionsFor(treeId()))

  /** 切树时只清本实例的列表缓存；未发布清单由状态条在切换激活树时统一 clear */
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

  /**
   * 同作者仅最早开放包可操作。groups 未装载时先 refresh。
   * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
   */
  async function ensureCanMerge(submissionId) {
    if (!submissionId) return { ok: false, reason: '缺少提交' }
    if (!groups.value.length) await refresh()
    const group = groups.value.find(g =>
      (g.submissions ?? []).some(s => s.id === submissionId),
    )
    if (!group) {
      await refresh()
    }
    const resolved = groups.value.find(g =>
      (g.submissions ?? []).some(s => s.id === submissionId),
    )
    if (!resolved) return { ok: false, reason: '找不到该提交，请刷新后重试' }
    if (!canMergeSubmission(resolved.submissions, submissionId)) {
      return { ok: false, reason: ORDER_LOCKED_REASON }
    }
    return { ok: true }
  }

  function snapshotLocal() {
    return {
      members:       JSON.parse(JSON.stringify(treeStore.members)),
      relationships: JSON.parse(JSON.stringify(treeStore.relationships)),
      titleAliases:  { ...treeStore.titleAliases },
    }
  }

  function restoreLocal(snapshot) {
    treeStore.members = JSON.parse(JSON.stringify(snapshot.members))
    treeStore.relationships = JSON.parse(JSON.stringify(snapshot.relationships))
    treeStore.titleAliases = { ...snapshot.titleAliases }
  }

  /** 待审合条目总数（pending + conflict），用于顶栏徽标 */
  const pendingTotal = computed(() =>
    groups.value.reduce((sum, g) =>
      sum + g.submissions.reduce((s, sub) => s + sub.counts.pending + sub.counts.conflict, 0), 0),
  )

  const hasPending = computed(() => pendingTotal.value > 0)

  const unpublishedCount = computed(() => reviewStore.unpublishedCountFor(treeId()))

  const hasUnpublished = computed(() => reviewStore.hasUnpublishedFor(treeId()))

  /** 开放但尚未写入本机待发布清单的包（§1.1 A / §7） */
  const unresolvedOpenIds = computed(() =>
    unresolvedOpenSubmissionIds(groups.value, pendingResolutions.value),
  )

  const hasUnresolvedOpen = computed(() => unresolvedOpenIds.value.length > 0)

  /** push 已成功、清单里还有未记账的包 */
  const needsRecord = computed(() => reviewStore.needsRecordFor(treeId()))

  /** 有待发布写入、尚未 push、且无未处理开放包时才可「立即发布」 */
  const canPublishNow = computed(() =>
    hasUnpublished.value && !needsRecord.value && !hasUnresolvedOpen.value,
  )

  /** 已发布但记账未完成 → 只允许重新记账 */
  const canRecordNow = computed(() => needsRecord.value)

  async function refresh() {
    const id = treeId()
    if (!id) return
    loading.value = true
    lastError.value = null
    try {
      // 上限与服务端 parseLimit 一致；审合顺序依赖列表完整度，尽量拉满
      const data = await listChanges({ treeId: id, limit: 200 })
      role.value = data?.role ?? null
      // tree-changes 按角色返回两种形状：
      //   owner  → { groups: [{ authorId, authorName, submissions }] }
      //   editor → { submissions: [...] }（只有自己的，故作者名可省略）
      // 之前只读 groups，协作者的「我的提交」永远是空列表。
      const list = Array.isArray(data?.submissions)
        ? [{ authorId: null, authorName: '', submissions: data.submissions }]
        : (data?.groups ?? [])
      // 组内按提交时间正序（服务端 owner 已正序；此处再排一次，兼容旧响应）
      groups.value = list
        .map(g => ({ ...g, submissions: sortSubmissionsAsc(g.submissions ?? []) }))
        .filter(g => g.submissions.length > 0)
      updatedAt.value = data?.updatedAt ?? null
    } catch (e) {
      lastError.value = e
      groups.value = []
    } finally {
      loading.value = false
    }
  }

  /**
   * 阶段一：把整包待处理条目写入本机（全有或全无，不可部分接受）。
   *
   * @param {object} params
   * @param {string} params.submissionId
   * @param {object[]} params.items 该包全部条目
   * @param {Array<string|number>} [params.selectedIds] 要接受的条目 id；缺省 = 全部 pending/conflict
   * @param {(graph: object) => { errors: any[] }} [params.validate]
   * @returns {Promise<{
   *   ok: boolean, appliedIds?: any[], conflicts?: any[], implied?: any[],
   *   blocked?: any[], reason?: string
   * }>}
   */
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

    if (needsRecord.value) {
      return { ok: false, reason: '上一轮已发布但确认未完成，请先点「确认接受」' }
    }

    if (pendingResolutions.value.some(e => e.submissionId === submissionId)) {
      return { ok: false, reason: '该提交已写入本地，请先发布或撤回' }
    }

    // 0. 对齐检查：本机必须已是云端最新正式版。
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
      : (items ?? []).filter(isOpenItem).map(it => it.id)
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

    treeStore.members = result.graph.members
    treeStore.relationships = result.graph.relationships
    treeStore.titleAliases = { ...result.graph.titleAliases }

    const appliedIds = result.applied.map(it => it.id)
    if (appliedIds.length > 0) {
      // 首次写入时把 before 快照交给 store；多包连续处理共用最早那份
      reviewStore.appendPendingResolution(
        id,
        { submissionId, itemIds: appliedIds },
        before,
      )
    }

    return {
      ok: appliedIds.length > 0,
      appliedIds,
      conflicts: result.conflicts,
      blocked,
      implied,
      reason: appliedIds.length > 0 ? undefined : '没有可写入的条目',
    }
  }

  /**
   * 对清单内剩余包只调 resolveAll（不再 push）。
   * 成功的包从清单移除；失败的留下，publishedAt 保留供重试。
   */
  async function recordPending(appliedUpdatedAt) {
    const id = treeId()
    const entries = [...pendingResolutions.value]
    const failed = []
    let recorded = 0
    let warned = false

    for (const entry of entries) {
      try {
        await resolveAllChanges({
          submissionId: entry.submissionId,
          decision: 'accept',
          appliedUpdatedAt,
        })
        recorded += entry.itemIds.length
      } catch (e) {
        lastError.value = e
        failed.push(entry)
        if (!warned) {
          ElMessage.warning(RECORD_RETRY_REASON)
          warned = true
        }
      }
    }

    if (failed.length === 0) {
      reviewStore.clearUnpublished()
      await refresh()
      return { ok: true, count: recorded }
    }

    reviewStore.retainPendingResolutions(id, failed)
    await refresh()
    return { ok: false, count: recorded, reason: RECORD_RETRY_REASON, needsRecord: true }
  }

  /**
   * 阶段二：发布本机正式树，成功后批量记账。
   * 若上次 push 已成功、仅记账失败，则跳过 push，只重试 resolveAll。
   *
   * `publish` 的签名是 (treeId) —— 本机树已经在 applySelection 里改好，
   * 发布方（useCloudSync.publishTree）直接读 store 推送。
   * 早前这里按 (graph) 传参，treeId 收到的是对象，publishTree 找不到树返回 null，
   * 表现为「发布未完成，本机已回滚」——审合的最后一步永远走不通。
   *
   * @param {(treeId: string, options?: { resolvingSubmissionIds?: string[] }) => Promise<{ updatedAt: string } | null>} publish
   * @returns {Promise<{ ok: boolean, count?: number, reason?: string, needsRecord?: boolean }>}
   */
  async function publishPending(publish) {
    if (!pendingResolutions.value.length) return { ok: false, reason: '没有待发布的变更' }
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }

    publishing.value = true
    lastError.value = null
    try {
      const alreadyAt = reviewStore.publishedAtFor(id)
      if (alreadyAt) {
        // 补记账前确认云端仍停在那次 push 的版本：appliedUpdatedAt 是硬校验，
        // 若别的设备已推进，直接重试只会拿到 NOT_PUBLISHED，且永远不会成功。
        // 查询失败不阻塞：交给服务端兜底判定。
        await refresh()
        if (!lastError.value && updatedAt.value && updatedAt.value !== alreadyAt) {
          // 放弃待记账标记（包在服务端仍开放），回到列表重新处理
          reviewStore.clearUnpublished()
          return { ok: false, reason: CLOUD_MOVED_REASON }
        }
        return await recordPending(alreadyAt)
      }

      // 发布前刷新队列，避免漏掉审合期间新到的开放包
      await refresh()
      if (lastError.value) {
        return { ok: false, reason: lastError.value?.message ?? '无法确认待审队列，请稍后重试' }
      }
      if (hasUnresolvedOpen.value) {
        return { ok: false, reason: PUBLISH_QUEUE_REASON }
      }

      const entries = [...pendingResolutions.value]
      const snapshot = reviewStore.rollbackSnapshot
      // 本机待发布的这些包，服务端按清单豁免「队列非空」闸门（§1.1 A）
      const resolvingSubmissionIds = entries.map(e => e.submissionId)
      const pushed = await publish(id, { resolvingSubmissionIds })
      if (!pushed?.updatedAt) {
        // 发布被取消（破坏性收缩拦截）或失败：整批回滚，item 保持 pending
        if (snapshot) restoreLocal(snapshot)
        reviewStore.clearUnpublished()
        return { ok: false, reason: '发布未完成，本地已回滚' }
      }

      // 云端已一致：清掉回滚快照，记下版本；之后失败只重试记账
      reviewStore.markPublished(id, pushed.updatedAt)
      return await recordPending(pushed.updatedAt)
    } catch (e) {
      // 仅 push 阶段抛错才会走到这里；记账失败由 recordPending 吃掉
      if (!reviewStore.publishedAtFor(id)) {
        const snapshot = reviewStore.rollbackSnapshot
        if (snapshot) restoreLocal(snapshot)
        reviewStore.clearUnpublished()
        lastError.value = e
        return { ok: false, reason: e?.message ?? '发布失败，本地已回滚' }
      }
      lastError.value = e
      return { ok: false, count: 0, reason: RECORD_RETRY_REASON, needsRecord: true }
    } finally {
      publishing.value = false
    }
  }

  /** 放弃本机已写入但未发布的改动（整批回滚）；已发布待记账时不可撤 */
  function discardPending() {
    if (needsRecord.value) {
      return { ok: false, reason: '已发布到云端，不能撤回；请点「确认接受」' }
    }
    const snapshot = reviewStore.rollbackSnapshot
    if (snapshot) restoreLocal(snapshot)
    reviewStore.clearUnpublished()
    return { ok: true }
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
    pendingResolutions,
    unpublishedCount,
    hasUnpublished,
    hasPending,
    hasUnresolvedOpen,
    needsRecord,
    canPublishNow,
    canRecordNow,
    refresh,
    isAligned,
    planSelection,
    snapshotLocal,
    restoreLocal,
    applySelection,
    publishPending,
    discardPending,
    rejectAll,
  }
}

export { PUBLISH_QUEUE_REASON, RECORD_RETRY_REASON, CLOUD_MOVED_REASON }

export { ChangeSubmitError }
