/**
 * 成员 / 关系 id 生成器。
 *
 * id 在 Supabase 中是 bigint，且只需在同一棵族谱内唯一（主键为 tree_id + id）。
 * 协作后多写者可能同毫秒各自生成 id，因此用「毫秒 * 1000 + 会话内单调低位」：
 *   id = Date.now() * 1000 + (sessionBase + counter++) % 1000
 * 单设备内不撞号；跨设备同毫秒撞号概率约 1/1000。数值仍在 Number.MAX_SAFE_INTEGER 内。
 * 加载 / 导入已有数据后调用 reserveIds()，保证之后生成的 id 不会与已有 id 撞号。
 */
let last = 0
const sessionBase = Math.floor(Math.random() * 1000)
let counter = 0

export function nextId() {
  let id = Date.now() * 1000 + (sessionBase + counter++) % 1000
  // reserveIds 抬高 last 后，避免新 id 回落到已登记区间
  if (id <= last) id = last + 1
  last = id
  return id
}

/** 登记已存在的 id（如加载族谱、批量导入后），之后生成的 id 一定大于它们 */
export function reserveIds(ids) {
  for (const id of ids) {
    if (Number.isFinite(id) && id > last) last = id
  }
}
