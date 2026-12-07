/**
 * 成员 / 关系 id 生成器。
 *
 * id 在 Supabase 中是 bigint，且只需在同一棵族谱内唯一（主键为 tree_id + id），
 * 因此用「不小于当前毫秒时间戳的单调递增数」：同一毫秒内批量创建不重复，
 * 加载 / 导入已有数据后调用 reserveIds()，保证之后生成的 id 不会与已有 id 撞号。
 */
let last = 0

export function nextId() {
  last = Math.max(last + 1, Date.now())
  return last
}

/** 登记已存在的 id（如加载族谱、批量导入后），之后生成的 id 一定大于它们 */
export function reserveIds(ids) {
  for (const id of ids) {
    if (Number.isFinite(id) && id > last) last = id
  }
}
