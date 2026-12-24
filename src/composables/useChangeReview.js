/**
 * useChangeReview.js
 * owner 侧：拉取变更包 → 整包写入本机 → 同步时一起结案。
 *
 * 状态语义（服务端三态，本机另记「已处理待同步」）：
 *
 *   pending    待合并：云端有这个包，内容还没进正式版
 *   accepted   已合并：内容已经随某次同步进了云端正式版
 *   rejected   已拒绝
 *
 * 关键：**接受和拒绝都只改本机**。
 *   · 接受（applySelection）：把整包内容写进本机正式树，并把包 id 记进
 *     `zu_pu_accepted_subs_*`；服务端状态不动，仍是 pending。
 *   · 拒绝（rejectAll）：只把 `{ id, note }` 记进 `zu_pu_rejected_subs_*`，
 *     树内容不动，服务端状态不动。
 *   · 同步（syncPending）：push_tree，在一次事务里同时
 *     写入正式版 + 把两份清单里的包分别标成 accepted / rejected。
 *
 * 这样「服务端状态」永远等于「正式版内容」：
 *   要么包还没合进来（pending），要么合进来了且已上云（accepted）。
 *   不会出现旧模型的「accepted 但内容只在某台设备」的中间态，
 *   因此也不需要「已同步 / 待同步」的时间推导和跨设备物化。
 *
 * **没有闸门**：还有别的 pending 包没合进本次推送，也照样允许同步。
 * 那些包留在云端 pending，下次登录照常出现在抽屉里；它们的 based_on 会
 * 变陈旧，接受时由冲突判定给出提示（BASE_STALE / 画布冲突），而不是
 * 一刀切禁止 owner 推进自己的正式版。
 */
import { computed, ref, watch } from 'vue'
import { applyItems, detectConflicts, planClosure } from '../services/changeApply'
import {
  addAcceptedSubmissions,
  addRejectedSubmissions,
  clearAcceptedSubmissions,
  clearRejectedSubmissions,
  getAcceptedSubmissions,
  getRejectedSubmissions,
  getRejectNote,
  removeRejectedSubmission,
  retainAcceptedSubmissions,
  retainRejectedSubmissions,
  settleLocalResolved,
} from '../services/localReviewDecisions'
import {
  canMergeSubmission,
  sortSubmissionsAsc,
} from '../services/changeReviewOrder'
import { listAllChanges } from '../services/changeList'
import { isOwnerUnuploadedTreeNotFound } from '../services/changeSubmit'
import { getCloudCounts, getLocalCloudTs } from '../services/syncService'
import { evaluateShrink, SHRINK_MIN_LOST, SHRINK_RATIO } from '../services/syncGuard'
import { useChangeReviewStore } from '../stores/changeReviewStore'
import { useTreeListStore } from '../stores/treeListStore'
import { useTreeStore } from '../stores/treeStore'

/** 与 UI / Edge ORDER_LOCKED 同一句 */
const ORDER_LOCKED_REASON = '需先合并该协作者更早的提交'

export function useChangeReview(treeIdRef) {
  const treeStore = useTreeStore()
  const treeListStore = useTreeListStore()
  const changeReviewStore = useChangeReviewStore()

  /**
   * [{ authorId, authorName, authorActive, submissions: [...] }]
   * authorActive=false 表示该作者已离开/被移出协作，历史包仍在。
   */
  const groups           = ref([])
  /** owner | editor | null（来自 tree-changes，决定本面板是审合还是只读） */
  const role             = ref(null)
  const updatedAt        = ref(null)
  const loading          = ref(false)
  const syncing          = ref(false)
  const lastError        = ref(null)
  /** 本机已接受、尚未同步的包 id（与 localStorage 同步；切树时重读） */
  const acceptedIds      = ref([])
  /** 本机已拒绝、尚未同步的包 `[{ id, note }]`（同上） */
  const rejectedEntries  = ref([])

  /** 只有 owner 能审合；editor 打开同一面板时是只读的「我的提交」 */
  const canReview = computed(() => role.value === 'owner')

  function treeId() {
    const raw = treeIdRef
    if (typeof raw === 'function') return raw()
    if (raw && typeof raw === 'object' && 'value' in raw) return raw.value
    return raw
  }

  function readLocalDecisions(id) {
    acceptedIds.value = getAcceptedSubmissions(id)
    rejectedEntries.value = getRejectedSubmissions(id)
  }

  /** 切树时清掉本实例的列表缓存（面板与激活树必须一致，见 §4.7） */
  watch(
    () => treeId(),
    (next, prev) => {
      if (next === prev) return
      groups.value = []
      role.value = null
      updatedAt.value = null
      lastError.value = null
      readLocalDecisions(next)
    },
    { flush: 'sync' },
  )
  readLocalDecisions(treeId())

  // 两份清单被外部清空（整树被云端覆盖）时立刻重读：
  // ref 副本过期会让「同步」把内容已被冲掉的包标成 accepted。
  watch(
    () => changeReviewStore.localDecisionsSeq,
    () => readLocalDecisions(treeId()),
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

  /** 仍待合的条目总数，用于顶栏徽标 */
  const pendingTotal = computed(() =>
    allSubmissions.value
      .filter(s => s.status === 'pending')
      .reduce((sum, sub) => sum + (sub.total ?? sub.items?.length ?? 0), 0),
  )

  /**
   * 本机已接受、但还没同步的包。
   *
   * 服务端仍是 pending，所以「是否已写入本机」只能由本机清单判定。
   * 服务端已经结案（不在 pending 里）时清掉对应 id，避免误计。
   */
  const pendingAccepted = computed(() => {
    if (!acceptedIds.value.length) return []
    const byId = new Map(allSubmissions.value.map(s => [s.id, s]))
    return acceptedIds.value
      .map(id => byId.get(id))
      .filter(s => s && s.status === 'pending')
  })

  const hasPendingAccepted = computed(() => pendingAccepted.value.length > 0)

  const pendingAcceptedCount = computed(() =>
    pendingAccepted.value.reduce((sum, s) => sum + (s.total ?? s.items?.length ?? 0), 0),
  )

  /** 本机已拒绝、尚未同步的包（带上服务端包，便于展示条目数） */
  const pendingRejected = computed(() => {
    if (!rejectedEntries.value.length) return []
    const byId = new Map(allSubmissions.value.map(s => [s.id, s]))
    return rejectedEntries.value
      .map(e => {
        const sub = byId.get(e.id)
        return sub && sub.status === 'pending' ? { ...e, sub } : null
      })
      .filter(Boolean)
  })

  const hasPendingRejected = computed(() => pendingRejected.value.length > 0)

  /** 本机已处理、尚未同步的包数（接受 + 拒绝） */
  const localResolvedCount = computed(
    () => pendingAccepted.value.length + pendingRejected.value.length,
  )

  const hasLocalResolved = computed(() => localResolvedCount.value > 0)

  /** 某包是否「已写入本机、待同步」 */
  function isLocalPending(sub) {
    if (!sub || sub.status !== 'pending') return false
    return acceptedIds.value.includes(sub.id)
  }

  /** 某包是否「已在本机拒绝、待同步」 */
  function isLocalRejected(sub) {
    if (!sub || sub.status !== 'pending') return false
    return rejectedEntries.value.some(e => e.id === sub.id)
  }

  /** 本机暂存的拒绝原因（服务端还没收到） */
  function localRejectNote(sub) {
    if (!sub) return ''
    return getRejectNote(treeId(), sub.id) ?? ''
  }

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
      // 服务端已结案 / 已不存在的 id 从两份本机清单剔除，避免把过期 id 传去同步
      const stillPending = new Set(
        allSubmissions.value.filter(s => s.status === 'pending').map(s => s.id),
      )
      if (acceptedIds.value.some(id => !stillPending.has(id))) {
        acceptedIds.value = retainAcceptedSubmissions(id, [...stillPending])
      }
      if (rejectedEntries.value.some(e => !stillPending.has(e.id))) {
        rejectedEntries.value = retainRejectedSubmissions(id, [...stillPending])
      }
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
      // 查询失败时不能沿用旧的 updatedAt：同步对齐判定会拿到过期版本号。
      lastError.value = e
      groups.value = []
      updatedAt.value = null
    } finally {
      loading.value = false
    }
  }

  /**
   * 接受前的破坏性收缩预检。
   *
   * 规则与 `useCloudSync.pushGuarded` 完全一致（`evaluateShrink` + 同一组阈值），
   * 只是把判定提前到「写入本机」这一步：接受整包后，本机图就是下一次同步的
   * 整树 payload，此时若已比云端少一大截，同步必然被拦，不如在原因更清楚的地方拦。
   *
   * 拉不到云端计数时不拦（与 pushGuarded 一致，交给 RPC 乐观锁兜底）。
   *
   * @param {{ members: any[], relationships: any[] }} graph 写入后的图
   * @returns {Promise<string|null>} 命中则返回提示文案
   */
  async function checkAcceptedShrink(graph) {
    const id = treeId()
    let cloud
    try {
      cloud = await getCloudCounts(id)
    } catch {
      return null
    }
    const verdict = evaluateShrink(
      cloud,
      {
        members:       Array.isArray(graph?.members) ? graph.members.length : 0,
        relationships: Array.isArray(graph?.relationships) ? graph.relationships.length : 0,
      },
      { minLost: SHRINK_MIN_LOST, ratio: SHRINK_RATIO },
    )
    if (!verdict.block) return null
    return verdict.reason === 'empty-local'
      ? '写入后本地为空，与云端差异过大，已中止。请先拉取云端最新版本再处理提交'
      : `写入后将比云端少 ${verdict.lostMembers} 人，差异过大，已中止。请先拉取云端最新版本再处理提交`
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
    // 画布内存只装得下一棵树：写入 / 应用 / 预览都直接读写 treeStore。
    // 抽屉若停在别的树上，读写会落到错误的树（整树替换，等于串数据）。
    if (treeStore.loadedTreeId !== id) {
      return { ok: false, reason: '请先切换到该族谱再处理提交' }
    }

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
    // 已结案的包不能重复操作
    if (target && target.status !== 'pending') {
      return { ok: false, reason: '该提交已处理，请刷新查看' }
    }
    // 已在本机处理、只等同步的包：再操作会重复应用
    if (target && (isLocalPending(target) || isLocalRejected(target))) {
      return { ok: false, reason: '该提交已在本机处理，等待同步' }
    }
    if (!canMergeSubmission(resolved.submissions, submissionId)) {
      return { ok: false, reason: ORDER_LOCKED_REASON }
    }
    return { ok: true }
  }

  /**
   * 接受整包：只写入本机，并把 id 记进本机「待同步」清单。
   *
   * 服务端状态不动（仍 pending）—— 同步时才连同正式版一起结案。
   * 因此这里没有任何网络写入：写入失败只可能是校验 / 冲突，不需要回滚远端。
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

    // 整包写入会变成下一次同步的 payload。若本机在这之前已经比云端少了很多
    // （切设备 / 清缓存 / 曾用残缺数据覆盖过），接受会让下一次同步直接推这份
    // 残缺数据，把云端静默覆盖掉 —— 与 pushGuarded 的破坏性收缩拦截同口径，
    // 在这里提前拦下，而不是等到推送时才失败。
    const shrink = await checkAcceptedShrink(result.graph)
    if (shrink) return { ok: false, reason: shrink, blocked, implied }

    // 写入本地。接受不是画布编辑：只落盘，不走防抖自动 push。
    // 内容要等用户点「同步」才上云（同步与结案是同一个事务）。
    treeStore.programmaticLoad = true
    treeStore.members = result.graph.members
    treeStore.relationships = result.graph.relationships
    treeStore.titleAliases = { ...result.graph.titleAliases }
    treeStore.saveTree(id)

    acceptedIds.value = addAcceptedSubmissions(id, [submissionId])
    // 状态条与抽屉是两个 useChangeReview 实例：本机清单变了必须广播，
    // 否则状态条上的「N 条已合并，待同步」要等到下一次 refresh 才出现。
    changeReviewStore.noteLocalDecisionsChanged()

    return {
      ok: true,
      appliedIds: result.applied.map(it => it.id),
      conflicts: result.conflicts,
      blocked,
      implied,
    }
  }

  /**
   * 同步：把本机正式树推上云端，并在同一事务里把两份清单结案。
   *
   * `sync` 的签名是 (treeId, options)：本地树已在 applySelection / rejectAll
   * 里记好，同步方（useCloudSync.syncTree）直接读 store 推送。
   * options 里带：
   *   · acceptedSubmissionIds  本机已接受的包 → 服务端标 accepted
   *   · rejectingSubmissions   本机已拒绝的包 → 服务端标 rejected（可带原因）
   *
   * @param {(treeId: string, options?: object) => Promise<{ updatedAt: string } | null>} sync
   * @returns {Promise<{ ok: boolean, count?: number, reason?: string }>}
   */
  async function syncPending(sync) {
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }
    if (treeStore.loadedTreeId !== id) {
      return { ok: false, reason: '请先切换到该族谱再同步' }
    }
    // 以 localStorage 为准：ref 副本可能已被外部清空（整树被云端覆盖）
    readLocalDecisions(id)
    // 同步前刷新，拿到最新的包状态与正式版版本号
    await refresh()
    if (lastError.value) {
      return { ok: false, reason: lastError.value?.message ?? '无法确认待合队列，请稍后重试' }
    }
    const accepted = pendingAccepted.value
    const rejected = pendingRejected.value
    if (!accepted.length && !rejected.length) {
      return { ok: false, reason: '没有待同步的变更' }
    }
    if (!isAligned()) {
      return { ok: false, reason: '本机尚未对齐云端，请先同步后再处理' }
    }

    const acceptedCount = accepted.reduce((sum, s) => sum + (s.total ?? s.items?.length ?? 0), 0)
    const rejectedCount = rejected.reduce(
      (sum, e) => sum + (e.sub?.total ?? e.sub?.items?.length ?? 0), 0,
    )
    const count = acceptedCount + rejectedCount

    syncing.value = true
    lastError.value = null
    try {
      const payload = {
        resolvingSubmissionIds: accepted.map(e => e.id),
        rejectingSubmissions: rejected.map(e => ({ id: e.id, note: e.note ?? null })),
      }
      const pushed = await sync(id, payload)
      if (!pushed?.updatedAt) {
        // 同步被取消（破坏性收缩拦截）或失败。本地内容与清单都保留，重试即可。
        return { ok: false, reason: '同步未完成，改动仍在本地，可重试' }
      }
      // 已结案：只清这次真的传上去的 id（pushGuarded 通常已经清过，这里是幂等兜底）。
      // 下次刷新会看到这些包变成 accepted / rejected。
      settleLocalResolved(id, payload)
      acceptedIds.value = getAcceptedSubmissions(id)
      rejectedEntries.value = getRejectedSubmissions(id)
      // 清单已清空，通知状态条那个实例同步收敛
      changeReviewStore.noteLocalDecisionsChanged()
      await refresh()
      return { ok: true, count, acceptedCount, rejectedCount }
    } catch (e) {
      lastError.value = e
      return { ok: false, reason: e?.message ?? '同步失败，改动仍在本地' }
    } finally {
      syncing.value = false
    }
  }

  /**
   * 放弃本机已处理、尚未同步的内容：把树还原成云端正式版，并清空两份清单。
   * 提交包在云端仍是 pending，下次登录照常出现在抽屉里，重新处理即可。
   *
   * @param {(treeId: string) => Promise<object|null>} pull 拉取正式版（含 members / relationships）
   * @returns {Promise<{ ok: boolean, reason?: string }>}
   */
  async function discardLocalResolved(pull) {
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }
    if (treeStore.loadedTreeId !== id) {
      return { ok: false, reason: '请先切换到该族谱再处理提交' }
    }
    const snapshot = snapshotLocal()

    // 先拉到云端正式版，成功了再清清单：
    // 拉取失败时内容与清单都原样保留，用户还能重试或改为同步。
    let cloud = null
    try {
      cloud = typeof pull === 'function' ? await pull(id) : null
    } catch (e) {
      restoreLocal(snapshot)
      return { ok: false, reason: e?.message ?? '还原失败' }
    }
    if (!cloud || !Array.isArray(cloud.members)) {
      return { ok: false, reason: '读取不到云端版本，请稍后重试' }
    }
    // 拉取期间树可能已被移除（退出登录 / 离开协作）：不能把刚删掉的本地键写回去
    if (!treeListStore.trees.some(t => t.id === id)) {
      return { ok: false, reason: '该族谱已不在列表中' }
    }

    clearAcceptedSubmissions(id)
    clearRejectedSubmissions(id)
    acceptedIds.value = []
    rejectedEntries.value = []
    // 状态条那个实例也要立刻清零，否则「N 条待同步」会残留到下次轮询
    changeReviewStore.noteLocalDecisionsChanged()
    restoreLocal({
      members: cloud.members,
      relationships: cloud.relationships ?? [],
      titleAliases: cloud.titleAliases ?? {},
    })
    treeStore.saveTree(id)
    return { ok: true }
  }

  /**
   * 整包拒绝（同样受同作者时间正序约束）。
   *
   * **只记本机**：拒绝不改树内容，但也不立刻写库 —— 与服务端状态一起在
   * 同步时提交，这样「本机看到的」和「库里记的」永远同一时刻收敛。
   * 好处是拒错了可以在同步前撤回，不会留下对方已经看到的「已拒绝」。
   *
   * @param {{ submissionId: string, note?: string }} params
   */
  async function rejectAll({ submissionId, note }) {
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }
    const order = await ensureCanMerge(submissionId)
    if (!order.ok) return order
    const trimmed = typeof note === 'string' ? note.trim().slice(0, 100) : ''
    rejectedEntries.value = addRejectedSubmissions(id, [{
      id: submissionId,
      note: trimmed || null,
    }])
    changeReviewStore.noteLocalDecisionsChanged()
    return { ok: true }
  }

  /**
   * 撤回本机拒绝（同步前还能改主意）。
   * @param {string} submissionId
   */
  function undoReject(submissionId) {
    const id = treeId()
    if (!id) return { ok: false, reason: '缺少族谱' }
    rejectedEntries.value = removeRejectedSubmission(id, submissionId)
    changeReviewStore.noteLocalDecisionsChanged()
    return { ok: true }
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
    syncing,
    lastError,
    pendingTotal,
    pendingAcceptedCount,
    hasPendingAccepted,
    pendingRejected,
    hasPendingRejected,
    hasLocalResolved,
    localResolvedCount,
    acceptedIds,
    rejectedEntries,
    isAligned,
    isLocalPending,
    isLocalRejected,
    localRejectNote,
    refresh,
    planSelection,
    restoreLocal,
    applySelection,
    discardLocalResolved,
    syncPending,
    rejectAll,
    undoReject,
  }
}
