/**
 * useKinshipTitles.js
 * 给定 currentMember + members + relationships + titleAliases，分块异步计算每个成员对当前人的称呼。
 * 分块是为了避免大家谱（成员数多）时一次性计算阻塞主线程；用 AbortController 取消过期的计算。
 *
 * 上屏策略：算完再一次性交付（onDone），不再逐批 onChunk。
 * 逐批上屏会让卡片一部分有称谓、一部分没有，`has-kinship` 的排版切换又带动
 * padding / 头像尺寸过渡，视觉上就是整片卡片分批跳动。现在只在全部算完时切一次。
 *
 * 返回：
 *   kinshipTitles - ShallowRef<Map<memberId, TitleResult>>  缓存的称呼（算完才整体替换）
 *   isLoading     - Ref<boolean>                            是否仍在计算中
 *   recompute()   - 触发一次新的计算，取消上一次未完成的计算
 *                   opts.defer：拖动视口期间先记下，等手松开再算（见 useKinshipTitles 注释）
 */

import { nextTick, ref, shallowRef } from 'vue'
import { buildContext, calcTitle } from '../utils/kinship/index.js'

const DEFAULT_CHUNK_SIZE = 30

export function useKinshipTitles() {
  const kinshipTitles = shallowRef(new Map())
  const isLoading = ref(false)
  let controller = null
  /** 被 defer 推迟的最新一次请求参数 */
  let deferred = null

  async function recompute(currentMember, members, relationships, titleAliases, opts = {}) {
    controller?.abort()

    if (!currentMember) {
      deferred = null
      kinshipTitles.value = new Map()
      isLoading.value = false
      return
    }

    // 拖动中先不动：算称呼要遍历全图，占用主线程会直接卡住平移的手感
    if (opts.defer) {
      deferred = { currentMember, members, relationships, titleAliases, opts: { defer: false } }
      return
    }
    deferred = null

    controller = new AbortController()
    const { signal } = controller
    isLoading.value = true
    // 先清空旧结果：称呼是「相对当前人」的，留着上一个人的结果会错得离谱。
    // 卡片此时显示加载点，等下面一次性替换。
    kinshipTitles.value = new Map()

    const result = await computeKinshipTitles({
      currentMemberId: currentMember.id,
      members,
      relationships,
      titleAliases,
      signal,
    })

    if (signal.aborted) return
    if (result) kinshipTitles.value = result
    isLoading.value = false
  }

  /** 把拖动期间积压的那次计算补上 */
  function flushDeferred() {
    const pending = deferred
    if (!pending) return
    deferred = null
    recompute(
      pending.currentMember,
      pending.members,
      pending.relationships,
      pending.titleAliases,
      pending.opts,
    )
  }

  return { kinshipTitles, isLoading, recompute, flushDeferred }
}

/**
 * 纯函数：不依赖 Vue，可独立测试。全部算完后返回完整 Map；被取消或无人接收时返回 null。
 * 分块之间让出主线程，保证计算期间 UI 仍可响应。
 */
export async function computeKinshipTitles({
  currentMemberId,
  members,
  relationships,
  titleAliases,
  chunkSize = DEFAULT_CHUNK_SIZE,
  signal,
  onChunk,
}) {
  await nextTick() // 让 UI 先完成当前帧渲染
  if (signal?.aborted) return null

  const context = buildContext(currentMemberId, members, relationships)
  const result = new Map()

  for (let i = 0; i < members.length; i += chunkSize) {
    if (signal?.aborted) return null

    const end = Math.min(i + chunkSize, members.length)
    for (let j = i; j < end; j++) {
      result.set(
        members[j].id,
        calcTitle(currentMemberId, members[j].id, context, titleAliases ?? {}),
      )
    }
    // 兼容旧的逐批回调（测试与可能的渐进式 UI）；不传则只在结束时交付
    onChunk?.(new Map(result))

    // 让出主线程，保证 UI 可响应
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  if (signal?.aborted) return null
  return result
}
