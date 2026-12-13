import { describe, expect, it, beforeEach } from 'vitest'
import { parseCode, serializeCode } from '../../../src/utils/kinship/code.js'
import { normalizeLevels } from '../../../src/utils/kinship/normalize.js'
import {
  applyFoldGuards,
  isDirectionCollapse,
  tryFoldExtAtoms,
} from '../../../src/utils/kinship/fold.js'
import { lookupTitles } from '../../../src/utils/kinship/lookup.js'
import { initLexicon, resetLexiconForTests } from '../../../src/utils/kinship/lexicon/load.js'
import { resolveDisplay } from '../../../src/utils/kinship/resolveDisplay.js'
import { codeToPathText } from '../../../src/utils/kinship/pathText.js'

describe('normalizeLevels', () => {
  it('折叠非末位兄弟并去长幼标记', () => {
    expect(normalizeLevels('f,ob,s')).toEqual(
      expect.arrayContaining(['f,ob,s', 'f,xb,s']),
    )
    expect(normalizeLevels('f,xb,s&o')).toEqual(
      expect.arrayContaining(['f,xb,s&o', 'f,xb,s']),
    )
  })
})

describe('fold', () => {
  it('adopt 可折，step 不可折', () => {
    expect(tryFoldExtAtoms('adopt_f,f')).toEqual({
      code: 'f,f',
      folded: true,
    })
    expect(tryFoldExtAtoms('f,step_w')?.folded).toBe(false)
  })

  it('配偶叶为继/前继/伴侣时，长幼修饰符仍挂在最后一个非配偶原子上', () => {
    for (const leaf of ['w', 'h', 'ex_w', 'ex_h', 'step_w', 'step_h', 'ex_step_w', 'ex_step_h', 'partner', 'f_partner', 'm_partner']) {
      const code = `f,xb,s&o,${leaf}`
      expect(serializeCode(parseCode(code).atoms, parseCode(code).elderMark)).toBe(code)
    }
  })

  it('链尾的 partner/step/ex 不影响前面的 adopt_* 折价', () => {
    // 「我-养父-养父的爸爸」就是「父亲的父亲」= 祖父；
    // 养只修饰紧邻那一层，中文里没有「养祖父」这种东西。
    expect(tryFoldExtAtoms('adopt_f,f,step_w')).toEqual({ code: 'f,f,step_w', folded: true })
    expect(tryFoldExtAtoms('adopt_f,ex_step_w')).toEqual({ code: 'f,ex_step_w', folded: true })
    expect(tryFoldExtAtoms('adopt_m,ob,partner')).toEqual({ code: 'm,ob,partner', folded: true })
    expect(tryFoldExtAtoms('adopt_f,lb,partner')).toEqual({ code: 'f,lb,partner', folded: true })
  })

  it('单原子不折价，收养关系必须保留', () => {
    // 折成 f 会把「养父」变成「父亲」，收养关系就丢了。
    // 返回 null / folded:false 都表示「不折」，由手写词条命中。
    expect(tryFoldExtAtoms('adopt_f')?.folded ?? false).toBe(false)
    expect(tryFoldExtAtoms('adopt_s')?.folded ?? false).toBe(false)
  })

  it('护栏剔除自己', () => {
    expect(applyFoldGuards(['自己'])).toEqual({ titles: [], ok: false })
    expect(applyFoldGuards(['哥哥', '自己']).ok).toBe(true)
  })

  it('方向塌缩', () => {
    expect(isDirectionCollapse('adopt_s,f', 's,f')).toBe(true)
    expect(isDirectionCollapse('adopt_f,f', 'f,f')).toBe(false)
  })
})

describe('lookupTitles', () => {
  beforeEach(() => {
    resetLexiconForTests()
    initLexicon({
      f: ['爸爸'],
      'f,f': ['爷爷'],
      s: ['儿子'],
      's,f': ['自己'],
      'f,s': ['哥哥', '弟弟', '自己'],
      // 扩展原子词条与核心词条同源，测试夹具需自带
      adopt_s: ['养子'],
      'f,step_w': ['继母'],
      // 排行展开时上游只回空串，产物里出现过这种条目
      'f,f,f,ob': ['伯曾祖父'],
      'f,f,f,ob#1': [''],
      'f,f,f,ob#2': [''],
    })
  })

  it('养子单原子用手写，不折成儿子', () => {
    const r = lookupTitles('adopt_s')
    expect(r.standardTitles).toEqual(['养子'])
    expect(r.fixes).not.toContain('ext-atom-fold')
  })

  it('养父之父折价得爷爷', () => {
    const r = lookupTitles('adopt_f,f')
    expect(r.standardTitles).toEqual(['爷爷'])
    expect(r.fixes).toContain('ext-atom-fold')
  })

  it('养子的父方向塌缩 → 超出', () => {
    const r = lookupTitles('adopt_s,f')
    expect(r.beyondLexicon).toBe(true)
    expect(r.standardTitles).toEqual([])
  })

  it('继母不折价', () => {
    const r = lookupTitles('f,step_w')
    expect(r.standardTitles).toEqual(['继母'])
  })

  it('空串词条不算命中，回落到无排行的基础词条', () => {
    const r = lookupTitles('f,f,f,ob', { rank: 1 })
    expect(r.standardTitles).toEqual(['伯曾祖父'])
    expect(r.matchedCode).toBe('f,f,f,ob')
    expect(r.beyondLexicon).toBe(false)
  })

  it('空串词条在无基础词条时判为超出词库', () => {
    initLexicon({ 'f,f,f,ob#1': [''] })
    const r = lookupTitles('f,f,f,ob', { rank: 1 })
    expect(r.standardTitles).toEqual([])
    expect(r.beyondLexicon).toBe(true)
  })

  it('单原子扩展（含 ex_step_*）由手写命中，不折价', () => {
    initLexicon({ ex_step_w: ['前继妻'], 'f,step_w': ['继母'] })
    expect(lookupTitles('ex_step_w').standardTitles).toEqual(['前继妻'])
    expect(lookupTitles('ex_step_w').beyondLexicon).toBe(false)
  })

  it('养亲 + 继亲/伴侣叶可折出称谓', () => {
    initLexicon({ 'f,f,step_w': ['继祖母'], 'f,ex_step_w': ['前继母'] })
    expect(lookupTitles('adopt_f,f,step_w').standardTitles).toEqual(['继祖母'])
    expect(lookupTitles('adopt_f,ex_step_w').standardTitles).toEqual(['前继母'])
  })
})

describe('resolveDisplay / pathText', () => {
  it('别名整组覆盖', () => {
    expect(resolveDisplay('f,lb', 2, { 'f,lb': '小叔' }, ['叔叔'])).toBe('小叔')
  })

  it('code 转 pathText', () => {
    expect(codeToPathText('adopt_s')).toBe('养子')
    expect(codeToPathText(serializeCode(['f', 'lb']))).toBe('爸爸的弟弟')
  })
})
