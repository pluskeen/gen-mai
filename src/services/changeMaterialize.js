/**
 * changeMaterialize.js
 * 跨设备物化（§11.4 ③）：把「已接受但还没发布」的包重放到本机图上。
 *
 * 场景：设备 A 接受了包 S（状态 accepted，resolved_at > trees.updated_at），
 * 还没发布。设备 B 拉取云端版本后，云端并没有 S 的内容，
 * 但 S 的状态是 accepted —— 为了让两台设备看到同一棵树，
 * B 必须把 S 也写进本机。
 *
 * 三条硬约束：
 *   1. 重放安全：依赖 detectConflicts 与 applyItems 对「已应用」同口径（§11.5）。
 *      已应用过的包重放会全部落到 skipped，不会报冲突。
 *   2. 顺序：按 created_at 正序、逐包 planClosure 后应用。后一个包可能依赖
 *      前一个包新增的成员，所以必须串行、且把结果累积在同一张图上。
 *   3. 不静默覆盖：任一条目真的冲突 / 依赖缺失，整包跳过并报告，
 *      由 owner 决定是丢弃本机改动还是整包拒绝。
 */

import { applyItems, detectConflicts, planClosure } from './changeApply'

/**
 * @param {object} graph 起始图 { members, relationships, titleAliases }
 * @param {Array<object>} submissions 待物化的包（含 items），顺序不敏感（内部会排序）
 * @returns {{
 *   graph: object,
 *   applied: Array<{ submissionId: string, appliedIds: any[], skipped: number }>,
 *   skipped: Array<{ submissionId: string, reason: string }>,
 * }}
 */
export function materializeGraph(graph, submissions = []) {
  const working = {
    members:       (graph?.members ?? []).map(m => ({ ...m })),
    relationships: (graph?.relationships ?? []).map(r => ({ ...r })),
    titleAliases:  { ...(graph?.titleAliases ?? {}) },
  }

  const applied = []
  const skipped = []

  // 同作者顺序在服务端由 ORDER_LOCKED 保证；跨设备重放按绝对时间正序即可：
  // 早的包先落地，晚的包才可能引用它新增的成员。
  const ordered = [...submissions].sort((a, b) => {
    const ta = Date.parse(a?.createdAt ?? '') || 0
    const tb = Date.parse(b?.createdAt ?? '') || 0
    return ta - tb
  })

  for (const sub of ordered) {
    const items = sub?.items ?? []
    if (!items.length) continue

    // 依赖闭包：整包应用时必须能补齐依赖，否则跳过整包
    // （局部应用会让后面的包引用到不存在的成员）
    const ids = items.map(it => it.id)
    const { planIds, implied, blocked } = planClosure({ items, selectedIds: ids, graph: working })
    const missing = ids.filter(id => !planIds.includes(id))
    if (missing.length) {
      const hit = blocked.find(b => missing.includes(b.itemId))
      skipped.push({
        submissionId: sub.id,
        reason: hit?.reason ?? '依赖条目缺失，无法整包重放',
      })
      continue
    }

    const planned = items.filter(it => planIds.includes(it.id))
    const conflicts = detectConflicts(planned, working)
    if (conflicts.length > 0) {
      // 不静默覆盖：本机已有别的改动，交给 owner 处理
      skipped.push({
        submissionId: sub.id,
        reason: conflicts[0]?.reason ?? '本机已存在冲突改动',
      })
      continue
    }

    const result = applyItems(working, planned, { implied })
    working.members = result.graph.members
    working.relationships = result.graph.relationships
    working.titleAliases = { ...result.graph.titleAliases }

    if (result.conflicts.length > 0) {
      // 预判通过但写入仍冲突：说明口径仍有偏差，整包回退不可行（已写入部分），
      // 这里只记录，由调用方提示用户刷新后重试。
      skipped.push({
        submissionId: sub.id,
        reason: result.conflicts[0]?.reason ?? '重放时发生冲突',
      })
      continue
    }

    applied.push({
      submissionId: sub.id,
      appliedIds: result.applied.map(it => it.id),
      skipped: result.skipped.length,
    })
  }

  return { graph: working, applied, skipped }
}
