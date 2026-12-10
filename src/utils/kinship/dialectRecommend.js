/**
 * 方言推荐（仅别名编辑用）：按 relationCode 取粤语/北方词，与标准称谓相同则不返回。
 * 不参与运行时查词。
 */

import guangdongLexicon from '../../data/kinship-lexicon-guangdong.json'
import northLexicon from '../../data/kinship-lexicon-north.json'
import { lookupTitles } from './lookup.js'
import { normalizeLevels } from './normalize.js'

const DIALECTS = [
  { id: 'guangdong', label: '粤语', lexicon: guangdongLexicon },
  { id: 'north', label: '北方', lexicon: northLexicon },
]

/**
 * @param {string} code
 * @param {Record<string, string[]>} lexicon
 * @returns {{ key: string, titles: string[] }|null}
 */
function lookupDialectExact(code, lexicon) {
  for (const level of normalizeLevels(code)) {
    const titles = lexicon[level]
    if (Array.isArray(titles) && titles.length) {
      return { key: level, titles: titles.filter(Boolean) }
    }
  }
  return null
}

/**
 * @param {string} code
 * @param {{ standardTitles?: string[] }} [opts]
 * @returns {Array<{ id: string, label: string, titles: string[], matchedCode: string }>}
 */
export function getDialectRecommendations(code, opts = {}) {
  if (!code) return []

  const standardTitles = Array.isArray(opts.standardTitles)
    ? opts.standardTitles
    : lookupTitles(code).standardTitles
  const standardSet = new Set(
    (standardTitles ?? []).filter((t) => typeof t === 'string' && t),
  )

  const out = []
  for (const dialect of DIALECTS) {
    const hit = lookupDialectExact(code, dialect.lexicon)
    if (!hit?.titles?.length) continue
    const titles = hit.titles.filter((t) => !standardSet.has(t))
    if (!titles.length) continue
    out.push({
      id: dialect.id,
      label: dialect.label,
      titles,
      matchedCode: hit.key,
    })
  }
  return out
}

/** @returns {typeof DIALECTS} */
export function listDialectSources() {
  return DIALECTS.map(({ id, label }) => ({ id, label }))
}
