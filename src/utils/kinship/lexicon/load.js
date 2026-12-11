import coreLexicon from '../../../data/kinship-lexicon.json'

let _merged = null

/**
 * 词库为单一手维资产：`src/data/kinship-lexicon.json`。
 * 无第二份词表、无运行时拼接。
 * @param {Record<string, string[]>} [core]
 */
export function buildLexicon(core = coreLexicon) {
  return { ...core }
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
