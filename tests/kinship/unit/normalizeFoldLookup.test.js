import { describe, expect, it, beforeEach } from 'vitest'
import { serializeCode } from '../../../src/utils/kinship/code.js'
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
