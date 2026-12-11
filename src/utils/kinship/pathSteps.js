/**
 * 称呼推导路径的可视化步骤。
 *
 * 把 relationCode 拆成逐段原子链，并标出每一步的「世代位移」，供「称呼推导」弹框
 * 画阶梯/瀑布图：上行（父/母）抬一级，下行（子/女）降一级，兄弟姐妹与配偶保持同级。
 * 纯函数，不依赖布局与 store，便于单测。
 */

import { ATOM_LABEL, SPOUSE_ATOMS } from './atoms.js'
import { parseCode } from './code.js'

const UP_ATOMS = new Set(['f', 'm', 'adopt_f', 'adopt_m'])
const DOWN_ATOMS = new Set(['s', 'd', 'adopt_s', 'adopt_d', 'step_s', 'step_d'])
const SIBLING_ATOMS = new Set(['xb', 'ob', 'lb', 'xs', 'os', 'ls'])
const ADOPT_ATOMS = new Set(['adopt_f', 'adopt_m', 'adopt_s', 'adopt_d'])
const STEP_ATOMS = new Set([
  'step_w', 'step_h', 'step_s', 'step_d', 'ex_step_w', 'ex_step_h',
])
const EX_ATOMS = new Set(['ex_w', 'ex_h', 'ex_step_w', 'ex_step_h'])
/** 单独成码时表示「某人的伴侣」，属于上一代 */
const UP_PARTNER_ATOMS = new Set(['f_partner', 'm_partner'])

/** 原子 → 世代位移（相对上一层，非绝对层级） */
function levelDelta(atom, isSingleAtom, pathType) {
  if (UP_ATOMS.has(atom)) return 1
  if (DOWN_ATOMS.has(atom)) return -1
  if (isSingleAtom && UP_PARTNER_ATOMS.has(atom)) return 1
  if (pathType === 'co-spouse') return 0
  return 0
}

/** 原子 → 图形分类（决定连线与节点的配色） */
export function atomKind(atom, pathType = null) {
  if (!atom) return 'self'
  if (pathType === 'co-spouse') return 'spouse'
  if (UP_ATOMS.has(atom)) return 'up'
  if (DOWN_ATOMS.has(atom)) return 'down'
  if (SIBLING_ATOMS.has(atom)) return 'sibling'
  if (SPOUSE_ATOMS.has(atom) || UP_PARTNER_ATOMS.has(atom)) return 'spouse'
  if (STEP_ATOMS.has(atom) || EX_ATOMS.has(atom)) return 'spouse'
  return 'other'
}

/** 拟制 / 继亲 / 离异等非纯血亲关系，连线画虚线 */
export function isDashedAtom(atom) {
  return ADOPT_ATOMS.has(atom) || STEP_ATOMS.has(atom) || EX_ATOMS.has(atom)
}

/** 长幼标记只能落在「码尾最后一个非配偶原子」上（与 pathText 口径一致） */
function tailNonSpouseIndex(atoms) {
  let i = atoms.length - 1
  while (i >= 0 && SPOUSE_ATOMS.has(atoms[i])) i -= 1
  return i
}

/**
 * @param {string} atom
 * @param {{ elderMark?: '&o'|'&l'|null, isTail?: boolean, pathType?: string|null }} [opts]
 */
export function atomStepLabel(atom, { elderMark = null, isTail = false, pathType = null } = {}) {
  if (pathType === 'co-spouse') return '同夫'
  if (elderMark && isTail) {
    if (elderMark === '&o') {
      if (atom === 'xb') return '哥哥'
      if (atom === 'xs') return '姐姐'
    }
    if (elderMark === '&l') {
      if (atom === 'xb') return '弟弟'
      if (atom === 'xs') return '妹妹'
    }
  }
  return ATOM_LABEL[atom] ?? atom
}

/**
 * 生成推导路径的逐段步骤（含基准人「我」与目标人两端的收尾节点）。
 *
 * @param {{
 *   relationCode?: string|null,
 *   baseName?: string,
 *   targetName?: string,
 *   pathType?: string|null,
 *   memberIds?: Array<string|number|null>,
 *   nameOf?: (id: string|number) => string|null|undefined,
 * }} opts
 * @returns {Array<{
 *   id: string, atom: string|null, label: string, title: string, sub: string, code: string,
 *   kind: string, level: number, dashed: boolean, isBase: boolean, isTarget: boolean,
 *   memberId: string|number|null, memberName: string|null,
 * }>}
 */
export function buildPathSteps({
  relationCode,
  baseName = '',
  targetName = '',
  pathType = null,
  memberIds = [],
  nameOf = null,
} = {}) {
  const { atoms, elderMark } = parseCode(relationCode)
  if (!atoms.length) return []

  const tailIdx = tailNonSpouseIndex(atoms)
  const isSingle = atoms.length === 1
  const nameAt = (i) => {
    const id = memberIds?.[i]
    if (id == null) return null
    const name = typeof nameOf === 'function' ? nameOf(id) : null
    return name || null
  }

  const steps = [{
    id: 'self',
    atom: null,
    label: '我',
    title: baseName || '我',
    sub: baseName,
    code: 'self',
    kind: 'self',
    level: 0,
    dashed: false,
    isBase: true,
    isTarget: false,
    memberId: null,
    // 基准人的姓名由 title / baseName 承担，memberName 只表示「路径中段的成员」
    memberName: null,
  }]

  let level = 0
  atoms.forEach((atom, i) => {
    level += levelDelta(atom, isSingle, pathType)
    const isLast = i === atoms.length - 1
    const label = atomStepLabel(atom, { elderMark, isTail: i === tailIdx, pathType })
    const memberId = memberIds?.[i] ?? null
    const memberName = nameAt(i)
    steps.push({
      id: `a${i}`,
      atom,
      label,
      // 图形节点标题：有真实姓名就用姓名，否则退回关系词
      title: memberName || (isLast ? (targetName || label) : label),
      sub: isLast ? targetName : '',
      code: atom,
      kind: atomKind(atom, pathType),
      level,
      dashed: isDashedAtom(atom),
      isBase: false,
      isTarget: isLast,
      memberId,
      memberName,
    })
  })

  return steps
}

/**
 * 完整的关系路径（从自己起），以 → 连接各段关系词。
 * 例：自己 → 爸爸 → 哥哥 → 儿子
 *
 * @param {Array<{ label: string, memberName?: string|null, isBase?: boolean }>} steps
 * @param {{ withNames?: boolean, selfLabel?: string }} [opts]
 * @returns {string}
 */
export function buildPathText(steps, { withNames = false, selfLabel = '自己' } = {}) {
  if (!Array.isArray(steps) || steps.length === 0) return ''
  return steps
    .map((s, i) => {
      if (i === 0) return selfLabel
      const name = withNames ? s.memberName : null
      return name ? `${s.label}（${name}）` : s.label
    })
    .join(' → ')
}

const PATH_TYPE_LABEL = Object.freeze({
  self: '本人',
  spouse: '配偶',
  partner: '非婚伴侣',
  'ex-in-law': '离异姻亲',
  'in-law': '姻亲',
  sibling: '兄弟姐妹',
  parent: '父母',
  ancestor: '祖辈',
  child: '子女',
  descendant: '后代',
  'peer-of-anchor': '长辈的同辈',
  'descendant-of-anchor': '长辈的后代',
  'co-spouse': '同夫',
  unresolved: '未连通',
})

export function pathTypeLabel(pathType) {
  if (!pathType) return '—'
  return PATH_TYPE_LABEL[pathType] ?? pathType
}
