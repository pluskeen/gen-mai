/**
 * 末端修正：长幼收窄（多候选 standardTitles）。
 */

import { getLexicon } from './lexicon/load.js'

let _elderToYounger = null

function ensureElderYoungerMap() {
  if (_elderToYounger) return
  _elderToYounger = new Map()
  const lexicon = getLexicon()
  for (const key of Object.keys(lexicon)) {
    if (!key.includes('&o')) continue
    const youngerKey = key.replace('&o', '&l')
    if (!lexicon[youngerKey]) continue
    const elderName = lexicon[key][0]
    const youngerName = lexicon[youngerKey][0]
    if (elderName && youngerName && elderName !== youngerName) {
      _elderToYounger.set(elderName, youngerName)
    }
  }
}

function detectElderYoungerPair(a, b) {
  ensureElderYoungerMap()
  if (_elderToYounger.get(a) === b) return { elderForm: a, youngerForm: b }
  if (_elderToYounger.get(b) === a) return { elderForm: b, youngerForm: a }
  return null
}

export function applyAgeDisambiguation(
  rawResults,
  targetBirthDate,
  ancestorChain,
  upCount,
  targetName,
  spouseBirthDate = null,
  subjectBirthDate = null,
  refBirthDate = null,
  altUsed = false,
) {
  if (rawResults.length < 2) return { results: rawResults, fix: null }

  if (altUsed) {
    const subject = subjectBirthDate ?? targetBirthDate
    if (!subject) {
      const who = targetName ? `${targetName}生日未填写` : '目标人生日未填写'
      return { results: rawResults, fix: `multi-result-retained:${who}` }
    }
    if (refBirthDate == null) {
      return {
        results: rawResults,
        fix: 'multi-result-retained:参照人生日未填写',
      }
    }
    const isElder = subject < refBirthDate
    return {
      results: [rawResults[isElder ? 0 : 1]],
      fix: 'age-disambiguated-vs-ref',
    }
  }

  let pair = null
  for (let i = 0; i < rawResults.length && !pair; i++) {
    for (let j = i + 1; j < rawResults.length; j++) {
      pair = detectElderYoungerPair(rawResults[i], rawResults[j])
      if (pair) break
    }
  }
  if (!pair) return { results: rawResults, fix: null }

  const refDepth = upCount - 2

  if (refBirthDate != null) {
    const subject = subjectBirthDate ?? targetBirthDate
    if (!subject) {
      const who = targetName ? `${targetName}生日未填写` : '目标人生日未填写'
      return { results: rawResults, fix: `multi-result-retained:${who}` }
    }
    const isElder = subject < refBirthDate
    return {
      results: [isElder ? pair.elderForm : pair.youngerForm],
      fix: 'age-disambiguated-vs-ref',
    }
  }

  if (refDepth >= 0) {
    const refPerson = ancestorChain[refDepth]
    const subject = subjectBirthDate ?? targetBirthDate
    if (!refPerson?.birthDate || !subject) {
      const who = !refPerson?.birthDate
        ? refPerson?.name
          ? `${refPerson.name}生日未填写`
          : '参照人生日未填写'
        : targetName
          ? `${targetName}生日未填写`
          : '目标人生日未填写'
      return { results: rawResults, fix: `multi-result-retained:${who}` }
    }
    const isElder = subject < refPerson.birthDate
    return {
      results: [isElder ? pair.elderForm : pair.youngerForm],
      fix: getAgeDisambiguationFix(refDepth),
    }
  }

  if (spouseBirthDate != null) {
    const subject = subjectBirthDate ?? targetBirthDate
    if (!subject) {
      const who = targetName ? `${targetName}生日未填写` : '目标人生日未填写'
      return { results: rawResults, fix: `multi-result-retained:${who}` }
    }
    const isElder = subject < spouseBirthDate
    return {
      results: [isElder ? pair.elderForm : pair.youngerForm],
      fix: 'age-disambiguated-vs-spouse',
    }
  }

  return { results: rawResults, fix: null }
}

function getAgeDisambiguationFix(depth) {
  if (depth === 0) return 'age-disambiguated-self-generation'
  if (depth === 1) return 'age-disambiguated-parent-generation'
  if (depth === 2) return 'age-disambiguated-grandparent-generation'
  if (depth === 3) return 'age-disambiguated-great-grandparent-generation'
  return `age-disambiguated-depth-${depth}-generation`
}

export function applyCorrections(
  internalPath,
  rawResults,
  targetBirthDate,
  ancestorChain,
  targetName,
  spouseBirthDate = null,
) {
  const {
    upCount,
    _subjectBirthDate,
    _refBirthDate,
    altRelationCode,
  } = internalPath
  let current = [...rawResults]
  const fixes = []

  if (current.length > 1) {
    const ageResult = applyAgeDisambiguation(
      current,
      targetBirthDate,
      ancestorChain,
      upCount ?? 0,
      targetName,
      spouseBirthDate,
      _subjectBirthDate ?? null,
      _refBirthDate ?? null,
      !!altRelationCode,
    )
    if (ageResult.fix) {
      current = ageResult.results
      fixes.push(ageResult.fix)
    }
  }

  const retainedMulti = fixes.some(
    (f) =>
      f === 'multi-result-retained' || f.startsWith('multi-result-retained:'),
  )

  if (current.length > 1 && !retainedMulti && !altRelationCode) {
    let hasPair = false
    for (let i = 0; i < current.length && !hasPair; i++) {
      for (let j = i + 1; j < current.length; j++) {
        if (detectElderYoungerPair(current[i], current[j])) {
          hasPair = true
          break
        }
      }
    }
    if (!hasPair) {
      current = [current[0]]
    }
  }

  if (current.length > 1 && !retainedMulti) {
    fixes.push('multi-result-retained')
  }

  return { finalResults: current, appliedFixes: fixes }
}

export function buildFinalTitle(finalResults, pathType) {
  if (pathType === 'self') return '本人'
  if (!finalResults || finalResults.length === 0) return null
  const unique = [...new Set(finalResults.filter(Boolean))]
  if (unique.length === 0) return null
  if (unique.length === 1) return unique[0]
  return unique.join(' / ')
}