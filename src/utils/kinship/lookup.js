/**
 * 运行时查词：规范化直查 →（可选）扩展折价后再直查。
 * 不含 oracle；扩展折价仅此处、且不入构建。
 */

import { isExtAtom } from './atoms.js'
import { codeWithRank } from './code.js'
import {
  applyFoldGuards,
  isDirectionCollapse,
  tryFoldExtAtoms,
} from './fold.js'
import { getLexicon } from './lexicon/load.js'
import { normalizeLevels } from './normalize.js'

/**
 * @param {string} code
 * @param {{ rank?: number|null, lexicon?: Record<string, string[]> }} [opts]
 * @returns {{
 *   standardTitles: string[],
 *   matchedCode: string|null,
 *   fixes: string[],
 *   beyondLexicon: boolean,
 * }}
 */
export function lookupTitles(code, opts = {}) {
  const lexicon = opts.lexicon ?? getLexicon()
  const rank = opts.rank ?? null
  const fixes = []

  if (!code) {
    return { standardTitles: [], matchedCode: null, fixes, beyondLexicon: true }
  }

  const hit = lookupExactLadder(code, rank, lexicon)
  if (hit) {
    return {
      standardTitles: hit.titles,
      matchedCode: hit.key,
      fixes,
      beyondLexicon: false,
    }
  }

  // 单原子扩展必须由手写命中；不折价（否则养子→儿子）
  const parts = code.split(',')
  if (parts.length === 1 && isExtAtom(parts[0].replace(/&[ol]$/, ''))) {
    return { standardTitles: [], matchedCode: null, fixes, beyondLexicon: true }
  }

  const folded = tryFoldExtAtoms(code)
  if (!folded?.folded) {
    return { standardTitles: [], matchedCode: null, fixes, beyondLexicon: true }
  }
  if (isDirectionCollapse(code, folded.code)) {
    return { standardTitles: [], matchedCode: null, fixes, beyondLexicon: true }
  }

  const foldedHit = lookupExactLadder(folded.code, rank, lexicon)
  if (!foldedHit) {
    return { standardTitles: [], matchedCode: null, fixes, beyondLexicon: true }
  }

  const guarded = applyFoldGuards(foldedHit.titles)
  if (!guarded.ok) {
    return { standardTitles: [], matchedCode: null, fixes, beyondLexicon: true }
  }

  fixes.push('ext-atom-fold')
  return {
    standardTitles: guarded.titles,
    matchedCode: foldedHit.key,
    fixes,
    beyondLexicon: false,
  }
}

function lookupExactLadder(code, rank, lexicon) {
  const levels = normalizeLevels(code)
  for (const level of levels) {
    if (rank != null && rank >= 1) {
      const rankedKey = codeWithRank(level, rank)
      const ranked = lexicon[rankedKey]
      if (hasDisplayableTitle(ranked)) {
        return { key: rankedKey, titles: ranked }
      }
    }
    const titles = lexicon[level]
    if (hasDisplayableTitle(titles)) {
      return { key: level, titles }
    }
  }
  return null
}

/**
 * 词条必须至少有一个非空称谓才算命中。
 * 词库里有 1,240 条排行键的值是 `[""]`（排行展开时上游返回空串），
 * 若当作命中会让 UI 显示空白而非「超出词库」。
 *
 * @param {unknown} titles
 * @returns {boolean}
 */
function hasDisplayableTitle(titles) {
  return Array.isArray(titles) && titles.some((t) => typeof t === 'string' && t.trim() !== '')
}
