import { ATOM_LABEL } from './atoms.js'
import { parseCode } from './code.js'

/**
 * 由 relationCode 生成推导路径文案（不再依赖上游投喂串）。
 * @param {string|null} code
 * @returns {string|null}
 */
export function codeToPathText(code) {
  if (!code) return null
  const { atoms, elderMark } = parseCode(code)
  if (!atoms.length) return null
  const labels = atoms.map((atom, i) => {
    const base = ATOM_LABEL[atom] ?? atom
    const isTailNonSpouse = i === atoms.length - 1
      || (i === atoms.length - 2 && (atoms[atoms.length - 1] === 'w' || atoms[atoms.length - 1] === 'h'))
    if (elderMark && isTailNonSpouse && atom !== 'w' && atom !== 'h') {
      if (elderMark === '&o' && (atom === 'xb' || atom === 'xs')) {
        return atom === 'xb' ? '哥哥' : '姐姐'
      }
      if (elderMark === '&l' && (atom === 'xb' || atom === 'xs')) {
        return atom === 'xb' ? '弟弟' : '妹妹'
      }
    }
    return base
  })
  return labels.join('的')
}
