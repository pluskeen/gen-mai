/**
 * 子女归属选项：与「管理子女归属」同构，添加子女复用同一套 value / 文案。
 * value → relationType（亲生/领养）+ otherParentId（另一方 / 不详 / 新建）。
 */
import { Gender } from '../config/relationTypes'
import { NEW_PARENT, UNKNOWN_PARENT } from './addRoles'

export const Affil = Object.freeze({
  ADOPTED_SINGLE: 'adopted_single',
  BORN_SINGLE: 'born_single',
  BORN_NEW: 'born_new',
  ADOPTED_NEW: 'adopted_new',
})

export function affilBornWith(id) {
  return `born_with_${id}`
}

export function affilAdoptedWith(id) {
  return `adopted_with_${id}`
}

/**
 * @returns {{ isAdopted: boolean, otherParentId: string|number|null, createNew: boolean }}
 */
export function parseAffiliation(choice) {
  if (choice == null || choice === '') {
    return { isAdopted: false, otherParentId: null, createNew: false }
  }
  if (choice === Affil.ADOPTED_SINGLE) {
    return { isAdopted: true, otherParentId: null, createNew: false }
  }
  if (choice === Affil.BORN_SINGLE || choice === UNKNOWN_PARENT) {
    return { isAdopted: false, otherParentId: null, createNew: false }
  }
  if (choice === Affil.BORN_NEW || choice === NEW_PARENT) {
    return { isAdopted: false, otherParentId: NEW_PARENT, createNew: true }
  }
  if (choice === Affil.ADOPTED_NEW) {
    return { isAdopted: true, otherParentId: NEW_PARENT, createNew: true }
  }
  const s = String(choice)
  if (s.startsWith('adopted_with_')) {
    return { isAdopted: true, otherParentId: s.slice('adopted_with_'.length), createNew: false }
  }
  if (s.startsWith('born_with_')) {
    return { isAdopted: false, otherParentId: s.slice('born_with_'.length), createNew: false }
  }
  // 兼容：裸成员 id 视为「与该方所生」
  return { isAdopted: false, otherParentId: choice, createNew: false }
}

/**
 * @param {{
 *   partners: { id: string|number, name: string }[],
 *   partnerRole: string,
 *   allowUnknown?: boolean,
 *   allowNew?: boolean,
 *   lockPartnerId?: string|number|null,
 * }} opts
 * lockPartnerId：家庭面板锁定另一方时，只保留该方的「所生 / 领养」（或不详 / 独自领养）
 */
export function buildAffiliationOptions({
  partners,
  partnerRole,
  allowUnknown = true,
  allowNew = false,
  lockPartnerId,
} = {}) {
  const options = []
  const locked = lockPartnerId !== undefined && lockPartnerId !== null

  if (locked) {
    if (lockPartnerId === UNKNOWN_PARENT || lockPartnerId === Affil.BORN_SINGLE) {
      options.push({ value: Affil.BORN_SINGLE, label: '另一方不详' })
      options.push({ value: Affil.ADOPTED_SINGLE, label: '独自领养' })
      return options
    }
    const partner = (partners ?? []).find((p) => String(p.id) === String(lockPartnerId))
    const name = partner?.name ?? String(lockPartnerId)
    options.push({
      value: affilBornWith(lockPartnerId),
      label: `和${partnerRole}【${name}】所生`,
    })
    options.push({
      value: affilAdoptedWith(lockPartnerId),
      label: `和${partnerRole}【${name}】领养`,
    })
    return options
  }

  for (const partner of partners ?? []) {
    options.push({
      value: affilBornWith(partner.id),
      label: `和${partnerRole}【${partner.name}】所生`,
    })
  }
  for (const partner of partners ?? []) {
    options.push({
      value: affilAdoptedWith(partner.id),
      label: `和${partnerRole}【${partner.name}】领养`,
    })
  }
  options.push({ value: Affil.ADOPTED_SINGLE, label: '独自领养' })
  if (allowUnknown) {
    options.push({ value: Affil.BORN_SINGLE, label: '另一方不详' })
  }
  if (allowNew) {
    options.push({ value: Affil.BORN_NEW, label: '＋ 新建另一方并所生' })
    options.push({ value: Affil.ADOPTED_NEW, label: '＋ 新建另一方并领养' })
  }
  return options
}

/** 打开弹框时的默认归属 */
export function defaultAffiliation({ partners, preset } = {}) {
  if (preset != null) {
    if (preset === UNKNOWN_PARENT) return Affil.BORN_SINGLE
    return affilBornWith(preset)
  }
  if ((partners ?? []).length === 1) return affilBornWith(partners[0].id)
  return null
}

export function childTitleLabel(gender, isAdopted) {
  if (isAdopted) return gender === Gender.FEMALE ? '养女' : '养子'
  return gender === Gender.FEMALE ? '女儿' : '儿子'
}

export function partnerRoleOf(anchorGender) {
  return anchorGender === Gender.FEMALE ? '父亲' : '母亲'
}
