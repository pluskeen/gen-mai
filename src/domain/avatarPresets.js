/**
 * 内置预设头像：清单在 src/data/avatar-presets-manifest.json（作为数据被 JS 引入，
 * 不能放在 public/ 下，否则构建/热更新会告警），图片仍由 public/avatars/presets/ 提供。
 * 成员 avatar 字段直接存 src 路径（与现有 URL 字段兼容）。
 */
import manifest from '../data/avatar-presets-manifest.json'
import { Gender } from '../config/relationTypes'

export const AVATAR_STYLES = Object.freeze([
  { id: 'ink-cn', label: '水墨国风' },
  { id: 'modern-cn', label: '现代华人' },
  { id: 'modern-intl', label: '现代国际' },
])

export const AVATAR_AGES = Object.freeze([
  { id: 'child', label: '少儿' },
  { id: 'adult', label: '青壮' },
  { id: 'elder', label: '长辈' },
])

/** @type {ReadonlyArray<{id:string,style:string,gender:'m'|'f',age:string,src:string,w:number,h:number}>} */
export const AVATAR_PRESETS = Object.freeze(manifest.map((item) => Object.freeze({ ...item })))

/** 预览期若已存写实套路径，回收到正式 presets 目录 */
export function previewAvatarSrc(src) {
  if (!src || typeof src !== 'string') return src || ''
  if (src.startsWith('/avatars/presets-realistic/')) {
    return src.replace('/avatars/presets-realistic/', '/avatars/presets/')
  }
  return src
}

export function genderToPresetCode(gender) {
  if (gender === Gender.MALE || gender === 'm') return 'm'
  if (gender === Gender.FEMALE || gender === 'f') return 'f'
  return null
}

/** 按公历出生年粗分年龄段；无日期时默认 adult */
export function ageBandFromBirthYear(birthYear, nowYear = new Date().getFullYear()) {
  const y = Number(birthYear)
  if (!Number.isFinite(y) || y <= 0) return 'adult'
  const age = nowYear - y
  if (age < 16) return 'child'
  if (age >= 60) return 'elder'
  return 'adult'
}

export function ageBandFromBirthDate(birthDate, nowYear = new Date().getFullYear()) {
  if (!birthDate || typeof birthDate !== 'string') return 'adult'
  const year = Number(birthDate.slice(0, 4))
  return ageBandFromBirthYear(year, nowYear)
}

/**
 * @param {{ style?: string|null, gender?: string|null, age?: string|null }} [filters]
 */
export function listAvatarPresets(filters = {}) {
  const g = genderToPresetCode(filters.gender)
  return AVATAR_PRESETS.filter((item) => {
    if (filters.style && item.style !== filters.style) return false
    if (g && item.gender !== g) return false
    if (filters.age && item.age !== filters.age) return false
    return true
  })
}

/**
 * 按性别/年龄/风格抽一张；无匹配时逐步放宽（先龄、再风格）。
 * @param {{ gender?: string, birthYear?: number, birthDate?: string, style?: string|null, rng?: () => number }} opts
 * @returns {string} avatar src 或 ''
 */
export function pickPresetAvatarSrc(opts = {}) {
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random
  const age =
    opts.age ||
    (opts.birthDate
      ? ageBandFromBirthDate(opts.birthDate)
      : ageBandFromBirthYear(opts.birthYear))

  const attempts = [
    { style: opts.style ?? null, gender: opts.gender, age },
    { style: opts.style ?? null, gender: opts.gender, age: null },
    { style: null, gender: opts.gender, age },
    { style: null, gender: opts.gender, age: null },
  ]

  for (const filters of attempts) {
    const pool = listAvatarPresets(filters)
    if (pool.length) {
      const idx = Math.floor(rng() * pool.length) % pool.length
      return pool[idx].src
    }
  }
  return ''
}
