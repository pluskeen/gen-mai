/** 称谓算法共享配置（pathFinder / 词库构建共用）。 */

export const ANCESTOR_DEPTH = {
  paternal: 5,
  mixed: 4,
}

/** 旁系向下展开层数（枚举/构建用） */
export const SIDE_DOWN_DEPTH = 3

/** 直系后代枚举层数（构建用） */
export const LINE_DOWN_DEPTH = 5

/** 排行上限；超过后用数字 + 词根 */
export const RANK_MAX = 10

export const ORDINAL = ['大', '二', '三', '四', '五', '六', '七', '八', '九', '十']

export function ordinalLabel(rank) {
  if (rank < 1) return null
  if (rank <= RANK_MAX) return ORDINAL[rank - 1]
  return String(rank)
}
