import { describe, expect, it } from 'vitest'
import { calcAllTitles } from '../../src/utils/kinship/index.js'
import { lookupTitles } from '../../src/utils/kinship/lookup.js'
import { m, rel } from './helpers.js'

/**
 * 回归：多婚 / 复杂婚姻场景下的「旁系亲属的非婚伴侣」与「侄孙辈往下」。
 *
 * 这两类此前都会落成「不可达」或「超出词库」：
 * 1. pathFinder 的 BFS 里对 sp.isPartner 直接 continue，导致张三的伴侣刘倩
 *    在 pathMap 里根本没有条目，界面上显示「不可达」。
 * 2. 词库在侄孙（lb,s,s）这一层往下整层缺失，算得出 code 但叫不出称谓。
 */

const ext = (id, name, gender) => ({ ...m(id, name, gender), isSpouseMember: true })

// 张老伯（本人）— 哥哥张老根 — 张老根的子女张大山/张大妹 …
// 张大山有多段婚姻（配偶李翠花 + 非婚伴侣赵小红）
const members = [
  m('base', '张老伯', 'male', '1940-01-01'),
  ext('base_w', '何氏', 'female'),
  m('dad', '张太公', 'male', '1910-01-01'),
  ext('mom', '陈氏', 'female'),
  m('bro', '张老根', 'male', '1938-01-01'),
  ext('s1', '刘氏', 'female'),
  m('son', '张大山', 'male', '1965-01-01'),
  ext('s1w', '李翠花', 'female'),
  ext('s1p', '赵小红', 'female'),
  m('dau', '张大妹', 'female', '1968-01-01'),
  ext('dauh', '吴二', 'male'),
  m('gs1', '张一', 'male', '1990-01-01'),
  ext('gs1w', '孙丽', 'female'),
  m('ggs', '张小刚', 'male', '2015-01-01'),
  m('gd', '张七', 'female', '1993-01-01'),
  ext('gdh', '石磊', 'male'),
  m('gdau', '石夏', 'female', '2018-01-01'),
]

const relationships = [
  rel('r1', 'base', 'base_w', 'spouse', { orderBy: { base: 1, base_w: 1 } }),
  rel('r2', 'dad', 'mom', 'spouse', { orderBy: { dad: 1, mom: 1 } }),
  rel('r3', 'dad', 'base', 'child', { otherParentId: 'mom' }),
  rel('r4', 'dad', 'bro', 'child', { otherParentId: 'mom' }),
  rel('r5', 'bro', 's1', 'spouse', { orderBy: { bro: 1, s1: 1 } }),
  rel('r6', 'bro', 'son', 'child', { otherParentId: 's1' }),
  rel('r7', 'bro', 'dau', 'child', { otherParentId: 's1' }),
  rel('r8', 'son', 's1w', 'spouse', { orderBy: { son: 1, s1w: 1 } }),
  rel('r9', 'son', 's1p', 'partner', { orderBy: { son: 2, s1p: 1 } }),
  rel('r10', 'dau', 'dauh', 'spouse', { orderBy: { dau: 1, dauh: 1 } }),
  rel('r11', 'son', 'gs1', 'child', { otherParentId: 's1w' }),
  rel('r12', 'gs1', 'gs1w', 'spouse', { orderBy: { gs1: 1, gs1w: 1 } }),
  rel('r13', 'gs1', 'ggs', 'child', { otherParentId: 'gs1w' }),
  rel('r14', 'son', 'gd', 'child', { otherParentId: 's1w' }),
  rel('r15', 'gd', 'gdh', 'spouse', { orderBy: { gd: 1, gdh: 1 } }),
  rel('r16', 'gd', 'gdau', 'child', { otherParentId: 'gdh' }),
]

const titles = calcAllTitles('base', members, relationships)
const titleOf = (id) => titles.get(id)?.finalResult ?? null
const codeOf = (id) => titles.get(id)?.relationCode ?? null

describe('旁系亲属的非婚伴侣不再「不可达」', () => {
  it('侄子的非婚伴侣能算出路径，不再缺 code', () => {
    expect(codeOf('s1p')).toBe('ob,s,partner')
    expect(titleOf('s1p')).toBe('侄子的伴侣')
  })

  it('code 能落回词库，不被判成超出词库', () => {
    expect(lookupTitles('ob,s,partner').beyondLexicon).toBe(false)
  })
})

describe('侄孙辈往下一层补齐称谓', () => {
  it('侄孙的儿子 = 侄曾孙', () => {
    expect(codeOf('ggs')).toBe('ob,s,s,s')
    expect(titleOf('ggs')).toBe('侄曾孙')
  })

  it('侄孙辈的配偶叶（侄孙婿）', () => {
    expect(codeOf('gdh')).toBe('ob,s,d,h')
    expect(titleOf('gdh')).toBe('侄孙婿')
  })

  it('侄外孙女 = 侄曾外孙女', () => {
    expect(codeOf('gdau')).toBe('ob,s,d,d')
    expect(titleOf('gdau')).toBe('侄曾外孙女')
  })
})

describe('整树在本视角下不应有超出词库的成员', () => {
  it('除本人外全部能叫出称谓', () => {
    const unreachable = members
      .filter((x) => x.id !== 'base')
      .filter((x) => {
        const code = codeOf(x.id)
        if (!code) return true
        return lookupTitles(code).beyondLexicon
      })
      .map((x) => `${x.name}(${codeOf(x.id)})`)
    expect(unreachable).toEqual([])
  })
})
