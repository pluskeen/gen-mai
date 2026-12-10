import { codeWithRank } from './code.js'

/**
 * 别名解析唯一入口。
 * display = alias[code#rank] ?? alias[code] ?? standard[0] ?? null
 *
 * @param {string} code
 * @param {number|null} rank
 * @param {Record<string, string>} aliases
 * @param {string[]|null} standardTitles
 * @returns {string|null}
 */
export function resolveDisplay(code, rank, aliases, standardTitles) {
  const map = aliases && typeof aliases === 'object' ? aliases : {}
  if (rank != null && rank >= 1) {
    const ranked = map[codeWithRank(code, rank)]
    if (typeof ranked === 'string' && ranked) return ranked
  }
  // 无 # 的别名 = 整组覆盖（含任意 rank）
  const group = map[code]
  if (typeof group === 'string' && group) return group

  if (Array.isArray(standardTitles) && standardTitles.length > 0) {
    return standardTitles[0] ?? null
  }
  return null
}
