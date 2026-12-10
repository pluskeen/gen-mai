import coreLexicon from '../../../data/kinship-lexicon.json'
import { EXT_LEXICON } from './extSeed.js'

let _merged = null

/**
 * 合并核心产物与扩展手写集。扩展覆盖同 key。
 * @param {Record<string, string[]>} [core]
 */
export function buildLexicon(core = coreLexicon) {
  return { ...core, ...EXT_LEXICON }
}

export function getLexicon() {
  if (!_merged) _merged = buildLexicon()
  return _merged
}

/** 测试注入 */
export function initLexicon(coreJson) {
  _merged = buildLexicon(coreJson ?? {})
  return _merged
}

export function resetLexiconForTests() {
  _merged = null
}
