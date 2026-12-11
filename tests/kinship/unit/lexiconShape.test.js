import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// 脚本用 .mjs 供 node 直接跑；测试侧复用同一份实现，避免两份逻辑漂移
import { normalizeLexicon, serializeLexicon } from '../../../scripts/kinship-lexicon-format.mjs'

const LEXICON_PATH = path.resolve(process.cwd(), 'src/data/kinship-lexicon.json')
const raw = fs.readFileSync(LEXICON_PATH, 'utf8')
const lexicon = JSON.parse(raw)

/**
 * 这些断言的作用是「锁住词库的维护形态」：
 * 形态一旦被破坏（有人把它压回单行、塞进空串、写重复标题），
 * PR 会在测试阶段就红掉，而不是等到运行时出现空白标题。
 */
describe('词库维护形态', () => {
  it('一键一行，便于 review 与 blame', () => {
    expect(raw.split('\n').length).toBeGreaterThan(Object.keys(lexicon).length)
  })

  it('缩进统一为两个空格', () => {
    const indented = raw.split('\n').filter((l) => l !== '{' && l !== '}' && l !== '')
    expect(indented.every((l) => l.startsWith('  "'))).toBe(true)
  })

  it('末尾有换行', () => {
    expect(raw.endsWith('\n')).toBe(true)
  })

  it('没有任何空串标题', () => {
    const empties = Object.entries(lexicon).filter(([, titles]) => titles.some((t) => t.trim() === ''))
    expect(empties.map(([k]) => k)).toEqual([])
  })

  it('没有空数组值', () => {
    const blank = Object.entries(lexicon).filter(([, titles]) => titles.length === 0)
    expect(blank.map(([k]) => k)).toEqual([])
  })

  it('每个键内部没有重复标题', () => {
    const dup = Object.entries(lexicon).filter(([, titles]) => new Set(titles).size !== titles.length)
    expect(dup.map(([k]) => k)).toEqual([])
  })

  it('已是格式化器产出的形态（跑 kinship:format 不会产生 diff）', () => {
    expect(serializeLexicon(normalizeLexicon(lexicon).lexicon)).toBe(raw)
  })
})

describe('格式化器', () => {
  it('删空串、去重、清空整条', () => {
    const { lexicon: out, dropped } = normalizeLexicon({
      a: ['甲', '', '甲', '  '],
      b: [''],
      c: ['乙'],
    })
    expect(out).toEqual({ a: ['甲'], c: ['乙'] })
    expect(dropped.emptyTitles).toBe(3)
    expect(dropped.dedupedKeys).toBe(1)
    expect(dropped.emptiedKeys).toBe(1)
  })

  it('保留标题原始顺序（[0] 语义不变）', () => {
    const { lexicon: out } = normalizeLexicon({ a: ['乙', '甲', '乙'] })
    expect(out.a).toEqual(['乙', '甲'])
  })

  it('保留键顺序', () => {
    const { lexicon: out } = normalizeLexicon({ z: ['末'], a: ['首'] })
    expect(Object.keys(out)).toEqual(['z', 'a'])
  })
})
