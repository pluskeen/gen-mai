/** 称谓算法共享配置（pathFinder / 词库构建共用）。 */

export const ANCESTOR_DEPTH = {
  paternal: 5,
  mixed: 4,
}

/**
 * 词库排行键上限：只展开 `#1..#RANK_MAX`，更高排行没有键，
 * 查词时回退到不带排行的词根（`lookup.js` 的 lookupExactLadder）。
 * 词库 lint 脚本共用本常量，避免两处各写一个 10。
 */
export const RANK_MAX = 10
