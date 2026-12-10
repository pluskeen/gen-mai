/**
 * 三级规范化（查词步骤 1，不含扩展原子折价）。
 * 精确 → 非末位兄弟折叠 → 去 &o/&l
 */

import { parseCode, serializeCode } from './code.js'

function foldMidSiblings(atoms) {
  if (atoms.length <= 1) return atoms
  return atoms.map((atom, i) => {
    if (i === atoms.length - 1) return atom
    if (atom === 'ob' || atom === 'lb') return 'xb'
    if (atom === 'os' || atom === 'ls') return 'xs'
    return atom
  })
}

/**
 * @param {string} code
 * @returns {string[]} 由精确到宽的候选 code 列表（去重保序）
 */
export function normalizeLevels(code) {
  if (!code) return []
  const out = []
  const push = (c) => {
    if (c && !out.includes(c)) out.push(c)
  }

  push(code)

  const { atoms, elderMark } = parseCode(code)
  const midFolded = foldMidSiblings(atoms)
  push(serializeCode(midFolded, elderMark))

  // 去长幼标记
  push(serializeCode(atoms, null))
  push(serializeCode(midFolded, null))

  return out
}
