/**
 * useKinshipTitles.js
 * 给定 currentMember + members + relationships + titleAliases，分块异步计算每个成员对当前人的称呼。
 * 分块是为了避免大家谱（成员数多）时一次性计算阻塞主线程；用 AbortController 取消过期的计算。
 *
 * 返回：
 *   kinshipTitles - ShallowRef<Map<memberId, TitleResult>>  当前已算出的称呼（增量更新）
 *   isLoading     - Ref<boolean>                            是否仍在计算中
 *   recompute()   - 触发一次新的计算，取消上一次未完成的计算
 */

import { nextTick, ref, shallowRef } from 'vue'
import { buildContext, calcTitle } from '../utils/kinship/index.js'

const DEFAULT_CHUNK_SIZE = 30

export function useKinshipTitles() {
  const kinshipTitles = shallowRef(new Map())
  const isLoading = ref(false)
  let controller = null

  async function recompute(currentMember, members, relationships, titleAliases) {
    controller?.abort()

    if (!currentMember) {
      kinshipTitles.value = new Map()
      isLoading.value = false
      return
    }

    controller = new AbortController()
    const { signal } = controller
    isLoading.value = true
    kinshipTitles.value = new Map() // 立即清除旧结果，避免展示前任成员的称呼

    await computeKinshipTitles({
      currentMemberId: currentMember.id,
      members,
      relationships,
      titleAliases,
      signal,
      onChunk: (partial) => {
        kinshipTitles.value = partial
      },
    })

    if (!signal.aborted) isLoading.value = false
  }

  return { kinshipTitles, isLoading, recompute }
}

// 纯函数：不依赖 Vue，可独立测试。每算完一批调用 onChunk(累积到目前为止的完整 Map)。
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
  if (signal?.aborted) return

  const context = buildContext(currentMemberId, members, relationships)
  const result = new Map()

  for (let i = 0; i < members.length; i += chunkSize) {
    if (signal?.aborted) return

    const end = Math.min(i + chunkSize, members.length)
    for (let j = i; j < end; j++) {
      result.set(
        members[j].id,
        calcTitle(currentMemberId, members[j].id, context, titleAliases ?? {}),
      )
    }
    onChunk?.(new Map(result))

    // 让出主线程，保证 UI 可响应
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}
