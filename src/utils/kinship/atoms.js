/** 核心原子、扩展原子、标签与折价映射。 */

export const CoreAtom = Object.freeze({
  F: 'f',
  M: 'm',
  H: 'h',
  W: 'w',
  S: 's',
  D: 'd',
  XB: 'xb',
  OB: 'ob',
  LB: 'lb',
  XS: 'xs',
  OS: 'os',
  LS: 'ls',
})

export const ExtAtom = Object.freeze({
  STEP_W: 'step_w',
  STEP_H: 'step_h',
  STEP_S: 'step_s',
  STEP_D: 'step_d',
  ADOPT_S: 'adopt_s',
  ADOPT_D: 'adopt_d',
  ADOPT_F: 'adopt_f',
  ADOPT_M: 'adopt_m',
  EX_W: 'ex_w',
  EX_H: 'ex_h',
  EX_STEP_W: 'ex_step_w',
  EX_STEP_H: 'ex_step_h',
  PARTNER: 'partner',
  F_PARTNER: 'f_partner',
  M_PARTNER: 'm_partner',
})

/** pathText / 构建文本兜底用 */
export const ATOM_LABEL = Object.freeze({
  f: '爸爸',
  m: '妈妈',
  h: '老公',
  w: '老婆',
  s: '儿子',
  d: '女儿',
  xb: '兄弟',
  ob: '哥哥',
  lb: '弟弟',
  xs: '姐妹',
  os: '姐姐',
  ls: '妹妹',
  step_w: '继妻',
  step_h: '继夫',
  step_s: '继子',
  step_d: '继女',
  adopt_s: '养子',
  adopt_d: '养女',
  adopt_f: '养父',
  adopt_m: '养母',
  ex_w: '前妻',
  ex_h: '前夫',
  partner: '伴侣',
  f_partner: '父亲的伴侣',
  m_partner: '母亲的伴侣',
  ex_step_w: '前继妻',
  ex_step_h: '前继夫',
})

/** 可折价扩展原子 → 核心原子（拟制血亲） */
export const FOLDABLE_TO_CORE = Object.freeze({
  adopt_f: 'f',
  adopt_m: 'm',
  adopt_s: 's',
  adopt_d: 'd',
})

export const NON_FOLDABLE_EXT = new Set([
  'step_w', 'step_h', 'step_s', 'step_d',
  'ex_w', 'ex_h', 'ex_step_w', 'ex_step_h',
  'partner', 'f_partner', 'm_partner',
])

/** 所有扩展原子（折价与否）；单原子扩展必须由手写词条命中，不折价 */
export const EXT_ATOMS = new Set([
  ...Object.keys(FOLDABLE_TO_CORE),
  ...NON_FOLDABLE_EXT,
])

/**
 * 配偶叶原子：出现在链尾、表示「某人的配偶」。
 * `serializeCode` 据此刻长幼修饰符应挂的位置——必须覆盖全部配偶类扩展原子，
 * 否则 `f,xb,s&o,step_w` 会被重建为 `f,xb,s,step_w&o`。
 */
export const SPOUSE_ATOMS = new Set([
  'w', 'h', 'ex_w', 'ex_h',
  'step_w', 'step_h', 'ex_step_w', 'ex_step_h',
  'partner', 'f_partner', 'm_partner',
])

export const SIBLING_SPECIFIC = new Set(['ob', 'lb', 'os', 'ls'])
export const SIBLING_UNKNOWN = new Set(['xb', 'xs'])

export function isExtAtom(atom) {
  return EXT_ATOMS.has(atom)
}

export function childAtom(gender, adopted) {
  if (adopted) return gender === 'female' ? ExtAtom.ADOPT_D : ExtAtom.ADOPT_S
  return gender === 'female' ? CoreAtom.D : CoreAtom.S
}

export function siblingAtom(gender, isElder) {
  if (isElder === true) return gender === 'female' ? CoreAtom.OS : CoreAtom.OB
  if (isElder === false) return gender === 'female' ? CoreAtom.LS : CoreAtom.LB
  return gender === 'female' ? CoreAtom.XS : CoreAtom.XB
}
