import { describe, expect, it } from 'vitest'
import { Gender } from '../../src/config/relationTypes'
import {
  AVATAR_PRESETS,
  AVATAR_STYLES,
  ageBandFromBirthYear,
  listAvatarPresets,
  pickPresetAvatarSrc,
} from '../../src/domain/avatarPresets'

describe('avatarPresets', () => {
  it('manifest 非空且含三套风格', () => {
    expect(AVATAR_PRESETS.length).toBeGreaterThan(20)
    const styles = new Set(AVATAR_PRESETS.map((p) => p.style))
    for (const s of AVATAR_STYLES) expect(styles.has(s.id)).toBe(true)
  })

  it('按性别/年龄过滤', () => {
    const men = listAvatarPresets({ gender: Gender.MALE, age: 'adult' })
    expect(men.length).toBeGreaterThan(0)
    expect(men.every((p) => p.gender === 'm' && p.age === 'adult')).toBe(true)
  })

  it('年龄段划分', () => {
    const now = 2026
    expect(ageBandFromBirthYear(2015, now)).toBe('child')
    expect(ageBandFromBirthYear(1990, now)).toBe('adult')
    expect(ageBandFromBirthYear(1960, now)).toBe('elder')
  })

  it('pick 可复现且返回合法 src', () => {
    let t = 1
    const rng = () => {
      t += 0x6d2b79f5
      return ((t >>> 0) % 1000) / 1000
    }
    const a = pickPresetAvatarSrc({
      gender: Gender.FEMALE,
      birthYear: 1990,
      style: 'modern-cn',
      rng,
    })
    t = 1
    const b = pickPresetAvatarSrc({
      gender: Gender.FEMALE,
      birthYear: 1990,
      style: 'modern-cn',
      rng,
    })
    expect(a).toBe(b)
    expect(a.startsWith('/avatars/presets/')).toBe(true)
  })
})
