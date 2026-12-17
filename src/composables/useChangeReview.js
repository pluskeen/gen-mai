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
 */
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { applyItems, detectConflicts, planClosure } from '../services/changeApply'
import {
  canMergeSubmission,
  isOpenItem,
  PUBLISH_QUEUE_REASON,
  sortSubmissionsAsc,
  unresolvedOpenSubmissionIds,
} from '../services/changeReviewOrder'
import {
  ChangeSubmitError,
  listChanges,
  resolveAllChanges,
  resolveChangeItem,
} from '../services/changeSubmit'
import { getLocalCloudTs } from '../services/syncService'
import { useTreeStore } from '../stores/treeStore'

/** 与 UI / Edge ORDER_LOCKED 同一句 */
const ORDER_LOCKED_REASON = '需先合并该协作者更早的提交'

export function useChangeReview(treeIdRef) {
  const treeStore = useTreeStore()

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

  /**
   * 已写入本机、待发布的记账清单。
   * [{ submissionId, itemIds: [], titles: string[] }]
   */
  const pendingResolutions = ref([])
  /** 第一次写入本机前的快照，发布失败时整批回滚 */
  let rollbackSnapshot = null

  function treeId() {
    const raw = treeIdRef
    if (typeof raw === 'function') return raw()
    if (raw && typeof raw === 'object' && 'value' in raw) return raw.value
    return raw
  }

  /** 切树时清掉未发布状态，避免旧树的 pendingResolutions / 快照串到新树（§10.5） */
  watch(
    () => treeId(),
    (next, prev) => {
      if (next === prev) return
      rollbackSnapshot = null
      pendingResolutions.value = []
      groups.value = []
      role.value = null
      updatedAt.value = null
      lastError.value = null
    },
    // 同步清空：否则切树后立刻 publish/apply 仍可能读到旧树待发布清单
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

  /** 已写入本机、尚未发布的条目数 */
  const unpublishedCount = computed(() =>
    pendingResolutions.value.reduce((sum, entry) => sum + entry.itemIds.length, 0),
  )

  const hasUnpublished = computed(() => unpublishedCount.value > 0)

  /** 开放但尚未写入本机待发布清单的包（§1.1 A / §7） */
  const unresolvedOpenIds = computed(() =>
    unresolvedOpenSubmissionIds(groups.value, pendingResolutions.value),
  )

  const hasUnresolvedOpen = computed(() => unresolvedOpenIds.value.length > 0)

  /** 有待发布写入，且无未处理开放包时才可「立即发布」 */
  const canPublishNow = computed(() => hasUnpublished.value && !hasUnresolvedOpen.value)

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
  async function applySelection({ submissionId, items, selectedIds, validate }) {
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }

    if (pendingResolutions.value.some(e => e.submissionId === submissionId)) {
      return { ok: false, reason: '该提交已写入本机，请先发布或撤回' }
    }

    // 0. 对齐检查：本机必须已是云端最新正式版。
    //    落后时若照常写入，push 会把其他设备的改动整树回退掉。
    if (!updatedAt.value) await refresh()
    if (!updatedAt.value) {
      return { ok: false, reason: '读取不到云端版本，请先同步' }
    }
    if (getLocalCloudTs(id) !== updatedAt.value) {
      return { ok: false, reason: '本机版本落后，请先拉取云端最新版本' }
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

    // 首次写入前拍快照（多包连续处理时共用最早的那份，保证能整批回滚）
    if (!rollbackSnapshot) rollbackSnapshot = before

    treeStore.members = result.graph.members
    treeStore.relationships = result.graph.relationships
    treeStore.titleAliases = { ...result.graph.titleAliases }

    const appliedIds = result.applied.map(it => it.id)
    if (appliedIds.length > 0) {
      pendingResolutions.value = [
        ...pendingResolutions.value,
        { submissionId, itemIds: appliedIds },
      ]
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
   * 阶段二：发布本机正式树，成功后批量记账。
   *
   * `publish` 的签名是 (treeId) —— 本机树已经在 applySelection 里改好，
   * 发布方（useCloudSync.publishTree）直接读 store 推送。
   * 早前这里按 (graph) 传参，treeId 收到的是对象，publishTree 找不到树返回 null，
   * 表现为「发布未完成，本机已回滚」——审合的最后一步永远走不通。
   *
   * @param {(treeId: string, options?: { resolvingSubmissionIds?: string[] }) => Promise<{ updatedAt: string } | null>} publish
   * @returns {Promise<{ ok: boolean, count?: number, reason?: string }>}
   */
  async function publishPending(publish) {
    if (!pendingResolutions.value.length) return { ok: false, reason: '没有待发布的变更' }
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }

    // 发布前刷新队列，避免漏掉审合期间新到的开放包
    await refresh()
    if (lastError.value) {
      return { ok: false, reason: lastError.value?.message ?? '无法确认待审队列，请稍后重试' }
    }
    if (hasUnresolvedOpen.value) {
      return { ok: false, reason: PUBLISH_QUEUE_REASON }
    }

    publishing.value = true
    lastError.value = null
    const entries = [...pendingResolutions.value]
    // 本机待发布的这些包，服务端按清单豁免「队列非空」闸门（§1.1 A）
    const resolvingSubmissionIds = entries.map(e => e.submissionId)
    try {
      const pushed = await publish(id, { resolvingSubmissionIds })
      if (!pushed?.updatedAt) {
        // 发布被取消（破坏性收缩拦截）或失败：整批回滚，item 保持 pending
        if (rollbackSnapshot) restoreLocal(rollbackSnapshot)
        rollbackSnapshot = null
        pendingResolutions.value = []
        return { ok: false, reason: '发布未完成，本机已回滚' }
      }

      // 记账：整包 resolveAll，服务端校验 appliedUpdatedAt == trees.updated_at
      let recorded = 0
      for (const entry of entries) {
        try {
          await resolveAllChanges({
            submissionId: entry.submissionId,
            decision: 'accept',
            appliedUpdatedAt: pushed.updatedAt,
          })
          recorded += entry.itemIds.length
        } catch (e) {
          lastError.value = e
          ElMessage.warning('已发布到云端，但部分提交记账失败，请稍后重试')
        }
      }

      rollbackSnapshot = null
      pendingResolutions.value = []
      await refresh()
      return { ok: true, count: recorded }
    } catch (e) {
      if (rollbackSnapshot) restoreLocal(rollbackSnapshot)
      rollbackSnapshot = null
      pendingResolutions.value = []
      lastError.value = e
      return { ok: false, reason: e?.message ?? '发布失败，本机已回滚' }
    } finally {
      publishing.value = false
    }
  }

  /** 放弃本机已写入但未发布的改动（整批回滚） */
  function discardPending() {
    if (rollbackSnapshot) restoreLocal(rollbackSnapshot)
    rollbackSnapshot = null
    pendingResolutions.value = []
  }

  /** 拒绝单条（不动正式树，不需要发布） */
  async function rejectItem({ submissionId, itemId, note }) {
    try {
      await resolveChangeItem({ submissionId, itemId, decision: 'reject', note })
      await refresh()
      return { ok: true }
    } catch (e) {
      lastError.value = e
      return { ok: false, reason: e?.message ?? '拒绝失败' }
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
    pendingResolutions,
    unpublishedCount,
    hasUnpublished,
    hasPending,
    hasUnresolvedOpen,
    canPublishNow,
    refresh,
    isAligned,
    applySelection,
    publishPending,
    discardPending,
    rejectItem,
    rejectAll,
  }
}

export { PUBLISH_QUEUE_REASON }

export { ChangeSubmitError }
