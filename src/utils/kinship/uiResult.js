/**
 * 调试输出与 UI 返回结构组装模块
 * 将内部路径对象、rawResults、finalResults 等组装为对外的 UIResult。
 */

// ─────────────────────────────────────────────
// fixSummary 映射表
// ─────────────────────────────────────────────
const FIX_SUMMARY_MAP = {
  'ext-atom-fold':                            '扩展原子折价查词',
  'multi-result-retained':                    '保留多候选结果',
  'age-disambiguated-self-generation':        '按同辈参照人生日收窄长幼',
  'age-disambiguated-parent-generation':      '按父辈参照人生日收窄长幼',
  'age-disambiguated-grandparent-generation': '按祖辈参照人生日收窄长幼',
  'age-disambiguated-great-grandparent-generation': '按曾祖辈参照人生日收窄长幼',
  'age-disambiguated-vs-ref':                 '按同辈参照人生日收窄长幼',
  'age-disambiguated-vs-spouse':              '按配偶生日收窄长幼',
}

/**
 * 单条修正标记 → 人读文本。
 * 空标记返回空串，未知标记原样返回，便于 UI 兜底。
 *
 * @param {string} key
 * @returns {string}
 */
export function fixTextOf(key) {
  if (!key) return ''
  if (key.startsWith('multi-result-retained:')) {
    return '保留多候选（' + key.slice('multi-result-retained:'.length) + '）'
  }
  if (key.startsWith('age-disambiguated-depth-')) {
    const depth = key.slice('age-disambiguated-depth-'.length).replace('-generation', '')
    return `按第${depth}代参照人生日收窄长幼`
  }
  return FIX_SUMMARY_MAP[key] ?? key
}

/**
 * 将 appliedFixes 字符串数组转换为人读文本。
 * 空数组 → "无"，多项以顿号拼接。
 *
 * @param {string[]} appliedFixes
 * @returns {string}
 */
export function buildFixSummary(appliedFixes) {
  if (!appliedFixes || appliedFixes.length === 0) return '无'
  return appliedFixes.map(fixTextOf).join('、')
}

/**
 * 组装完整 UI 返回结构。
 *
 * @param {object} member      - 目标成员对象 { id, name, gender, birthDate }
 * @param {object} internalPath - pathFinder 返回的结构化路径对象
 *   { pathType, relationshipText, upCount, _isAdopted?, rawCandidates? }
 * @param {string[]} rawResults  - relationship.js 原始输出（调用后写入）
 * @param {string[]} finalResults - 末端修正后的候选集合
 * @param {string[]} appliedFixes - 末端修正标记列表
 * @param {0|1} relationshipSex  - 调用 relationship.js 时使用的 sex 参数
 * @param {string|null} finalTitle - buildFinalTitle 生成的最终称呼
 * @returns {object} UIResult
 */
export function buildUIResult(member, internalPath, rawResults, finalResults, appliedFixes, relationshipSex, finalTitle) {
  const {
    pathType,
    anchorIds,
    steps,
    relationshipText,
    upCount,
    rawCandidates,
    atoms,
    _memberIds,
    rank,
  } = internalPath

  // 展示用的 relationshipResults：rawCandidates 优先（兄弟姐妹歧义场景），否则取 rawResults
  const relationshipResults = rawCandidates?.length ? rawCandidates : rawResults

  // 展示文本：多项用 " / " 分隔，无结果留空
  const relationshipResultText = relationshipResults.length
    ? relationshipResults.join(' / ')
    : ''

  return {
    // ── 顶层展示字段 ──────────────────────────────────
    memberId:               member.id,
    name:                   member.name ?? null,
    gender:                 member.gender ?? null,
    birthDate:              member.birthDate ?? null,
    title:                  finalTitle,
    pathText:               relationshipText ?? null,
    relationshipResults,
    relationshipResultText,
    fixSummary:             buildFixSummary(appliedFixes),
    finalResult:            finalTitle,
    finalResults:           finalResults,
    // 称谓标签：[{ text, sensitive }]，sensitive（非婚生）在分享、导出中默认隐藏
    tags:                   [],

    // ── 调试字段 ──────────────────────────────────────
    debug: {
      pathType,
      anchorIds:            anchorIds ?? [],
      steps:                steps ?? [],
      relationshipText:     relationshipText ?? null,
      relationshipSex,
      rawResults:           rawResults,
      appliedFixes:         appliedFixes,
      upCount:              upCount ?? 0,
      rawCandidates:        rawCandidates ?? null,
      finalResults,
      // 推导路径的原子链与逐步成员 id（与 atoms 等长，未知处为 null）
      atoms:                atoms ?? [],
      memberIds:            _memberIds ?? [],
      rank:                 rank ?? null,
    },
  }
}

/**
 * 返回一个空/无称呼的 UIResult（目标人与基准人无可识别关系时使用）。
 *
 * @param {object}      member
 * @param {string|null} reason - 未联通的原因文本，供 UI 展示
 */
export function buildEmptyUIResult(member, reason = null) {
  const result = buildUIResult(
    member,
    { pathType: 'unresolved', anchorIds: [], steps: [], relationshipText: null, upCount: 0 },
    [],
    [],
    [],
    1,
    null,
  )
  result.unreachableReason = reason
  return result
}
