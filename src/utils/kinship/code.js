/**
 * relationCode 序列化 / 解析。
 * 形态：atom[,atom…][ &o|&l ][ ,w|,h ]
 * 例：f,lb  |  f,xb,s&o  |  f,xb,s&o,w  |  adopt_s
 */

import { SPOUSE_ATOMS } from './atoms.js'

/**
 * @param {string[]} atoms
 * @param {'&o'|'&l'|null} [elderMark]
 * @returns {string}
 */
export function serializeCode(atoms, elderMark = null) {
  if (!atoms?.length) return ''
  const parts = [...atoms]
  if (elderMark === '&o' || elderMark === '&l') {
    let i = parts.length - 1
    while (i >= 0 && SPOUSE_ATOMS.has(parts[i])) i -= 1
    if (i < 0) return parts.join(',')
    parts[i] = `${parts[i]}${elderMark}`
  }
  return parts.join(',')
}

/**
 * @param {string} code
 * @returns {{ atoms: string[], elderMark: '&o'|'&l'|null }}
 */
export function parseCode(code) {
  if (!code) return { atoms: [], elderMark: null }
  const raw = code.split(',')
  let elderMark = null
  const atoms = raw.map((seg) => {
    if (seg.endsWith('&o')) {
      elderMark = '&o'
      return seg.slice(0, -2)
    }
    if (seg.endsWith('&l')) {
      elderMark = '&l'
      return seg.slice(0, -2)
    }
    return seg
  })
  return { atoms, elderMark }
}

/** code + 可选排行 → 别名/词库 key（精确排行用 #N） */
export function codeWithRank(code, rank) {
  if (rank == null || rank < 1) return code
  return `${code}#${rank}`
}
