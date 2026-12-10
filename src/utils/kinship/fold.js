/**
 * 扩展原子折价（第 4 级，仅运行时；构建期禁止）。
 * 仅 adopt_* → 核心；step/ex/partner 不折。
 */

import { FOLDABLE_TO_CORE, NON_FOLDABLE_EXT } from './atoms.js'
import { parseCode, serializeCode } from './code.js'

const SELF_TITLES = new Set(['自己', '我', '本人'])

/**
 * 将可折价扩展原子逐段替换为核心原子。
 * @returns {{ code: string, folded: boolean } | null} 无可折则 null；含不可折扩展则 { folded:false }
 */
export function tryFoldExtAtoms(code) {
  const { atoms, elderMark } = parseCode(code)
  if (!atoms.length) return null

  if (atoms.some((a) => NON_FOLDABLE_EXT.has(a))) {
    return { code: serializeCode(atoms, elderMark), folded: false }
  }

  let changed = false
  const next = atoms.map((atom) => {
    if (NON_FOLDABLE_EXT.has(atom)) return atom
    const core = FOLDABLE_TO_CORE[atom]
    if (!core) return atom
    changed = true
    return core
  })

  if (!changed) return null
  if (next.some((a) => NON_FOLDABLE_EXT.has(a))) {
    return { code: serializeCode(next, elderMark), folded: false, blocked: 'non-foldable-ext' }
  }
  return { code: serializeCode(next, elderMark), folded: true }
}

/**
 * 折价护栏：剔除「自己」；若清空则放弃。
 * @param {string[]} titles
 * @returns {{ titles: string[], ok: boolean }}
 */
export function applyFoldGuards(titles) {
  if (!titles?.length) return { titles: [], ok: false }
  const filtered = titles.filter((t) => !SELF_TITLES.has(t))
  if (filtered.length === 0) return { titles: [], ok: false }
  return { titles: filtered, ok: true }
}

/**
 * 方向塌缩粗检：单段 adopt_s/d + 上行 f/m 折成 s,f / d,m 等易成「自己」。
 * 细检仍依赖 applyFoldGuards；此处拦明显上下行对折。
 */
export function isDirectionCollapse(originalCode, foldedCode) {
  const { atoms: a } = parseCode(originalCode)
  const { atoms: b } = parseCode(foldedCode)
  if (a.length !== 2 || b.length !== 2) return false
  const up = new Set(['f', 'm', 'adopt_f', 'adopt_m'])
  const down = new Set(['s', 'd', 'adopt_s', 'adopt_d'])
  const wasDownThenUp = down.has(a[0]) && up.has(a[1])
  const foldedToSelfish = (b[0] === 's' || b[0] === 'd') && (b[1] === 'f' || b[1] === 'm')
  return wasDownThenUp && foldedToSelfish
}
