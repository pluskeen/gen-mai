/**
 * 末端业务修正模块
 * 在 relationship.js 调用之后，对 rawResults 进行末端修正：
 * 1. 前妻/前夫强制补全
 * 2. 养子/养女 → 儿子/女儿
 * 3. 年龄收窄（长幼分歧对 + ancestorChain 推导参照人）
 * 4. 多候选无法收窄时保留并标记
 */

import relationship from "relationship.js";

// ─────────────────────────────────────────────
// 长幼配对：从 relationship.js 数据自动提取
//
// relationship.js 内部用 key&o（年长）/ key&l（年幼）区分同辈长幼：
//   'f,xb,s&o' → ['堂哥']   'f,xb,s&l' → ['堂弟']
//   'f,xb,d&o' → ['堂姐']   'f,xb,d&l' → ['堂妹']
//   'f,f,xb,s&o' → ['堂伯'] 'f,f,xb,s&l' → ['堂叔']  …
// 遍历 relationship.data，提取所有 &o/&l 对，建立称呼级别的配对 Map。
// ─────────────────────────────────────────────

let _elderToYounger = null;

function ensureElderYoungerMap() {
  if (_elderToYounger) return;
  _elderToYounger = new Map();
  const data = relationship.data;
  for (const key of data.keys()) {
    if (!key.includes("&o")) continue;
    const youngerKey = key.replace("&o", "&l");
    if (!data.has(youngerKey)) continue;
    const elderName = data.get(key)[0];
    const youngerName = data.get(youngerKey)[0];
    if (elderName && youngerName && elderName !== youngerName) {
      _elderToYounger.set(elderName, youngerName);
    }
  }
}

/**
 * 判断两个候选是否构成长幼分歧对。
 * @returns {{ elderForm: string, youngerForm: string } | null}
 */
function detectElderYoungerPair(a, b) {
  ensureElderYoungerMap();
  if (_elderToYounger.get(a) === b) return { elderForm: a, youngerForm: b };
  if (_elderToYounger.get(b) === a) return { elderForm: b, youngerForm: a };
  return null;
}

// ─────────────────────────────────────────────
// 前妻/前夫强制补全
// ─────────────────────────────────────────────
/**
 * rawResults 为空且 pathType='spouse' 且文本为前妻/前夫时，强制补全。
 */
export function applyExSpouseOverride(pathType, relationshipText, rawResults) {
  if (pathType !== "spouse") return { results: rawResults, fix: null };
  if (rawResults.length > 0) return { results: rawResults, fix: null };
  if (relationshipText === "前妻" || relationshipText === "前夫") {
    return { results: [relationshipText], fix: "ex-spouse-override" };
  }
  return { results: rawResults, fix: null };
}

// ─────────────────────────────────────────────
// 养子/养女归一化
// ─────────────────────────────────────────────
/**
 * 领养子女统一展示为"儿子/女儿"。
 */
export function applyAdoptedChildNormalize(
  pathType,
  isAdopted,
  rawResults,
  targetGender,
) {
  if (!isAdopted || pathType !== "child")
    return { results: rawResults, fix: null };
  const normalized = targetGender === "male" ? "儿子" : "女儿";
  return { results: [normalized], fix: "adopted-child-normalized" };
}

/**
 * 外来配偶视角下，配偶名下未认领的直接子女显示为继子/继女。
 */
export function applyStepChildOverride(isStepChild, rawResults) {
  if (!isStepChild || !rawResults?.length) return { results: rawResults, fix: null };
  const mapped = rawResults.map((r) => {
    if (r === "儿子") return "继子";
    if (r === "女儿") return "继女";
    return r;
  });
  if (mapped.every((r, i) => r === rawResults[i])) {
    return { results: rawResults, fix: null };
  }
  return { results: mapped, fix: "step-child-override" };
}

// ─────────────────────────────────────────────
// 年龄收窄
// ─────────────────────────────────────────────
/**
 * 对多候选结果进行年龄收窄。
 *
 * @param {string[]} rawResults
 * @param {string|null} targetBirthDate
 * @param {Array<{id, name, birthDate}>} ancestorChain - buildAncestorChain 返回的链
 * @param {number} upCount - 到共同祖先的 up 步数
 * @param {string|null} [targetName] - 目标成员姓名（用于生日缺失提示）
 * @param {string|null} [spouseBirthDate] - 基准人主要配偶的生日（用于姻亲大/小收窄）
 * @param {string|null} [subjectBirthDate] - 姻亲路径中决定大/小的人的生日；
 *   null 时以 targetBirthDate 充当（目标本人即比较主体）；
 *   非 null 时为 via 中间人的生日（如堂大姨夫中的"堂姨子"）。
 * @param {string|null} [refBirthDate] - 有序候选对的比较参照人生日（如伯父/叔父场景中的父亲生日）
 * @param {boolean} [altUsed] - rawResults 是否为有序 [年长, 年幼] 对（来自 _altRelationshipText 双路调用）
 * @returns {{ results: string[], fix: string|null }}
 */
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
  if (rawResults.length < 2) return { results: rawResults, fix: null };

  // 有序候选对（_altRelationshipText 双路调用，rawResults[0]=年长, rawResults[1]=年幼）
  // 来自两次独立的 relationship.js 调用，最多产生 2 项，无需 detectElderYoungerPair
  if (altUsed) {
    const subject = subjectBirthDate ?? targetBirthDate;
    if (!subject) {
      const who = targetName ? `${targetName}生日未填写` : "目标人生日未填写";
      return { results: rawResults, fix: `multi-result-retained:${who}` };
    }
    if (refBirthDate == null) {
      return {
        results: rawResults,
        fix: "multi-result-retained:参照人生日未填写",
      };
    }
    const isElder = subject < refBirthDate;
    return {
      results: [rawResults[isElder ? 0 : 1]],
      fix: "age-disambiguated-vs-ref",
    };
  }

  // 在全部候选中搜索第一组长幼分歧对。
  // 支持 3+ 候选：relationship.js 偶尔返回 3 项，其中可能包含一组可收窄的长幼对。
  let pair = null;
  for (let i = 0; i < rawResults.length && !pair; i++) {
    for (let j = i + 1; j < rawResults.length; j++) {
      pair = detectElderYoungerPair(rawResults[i], rawResults[j]);
      if (pair) break;
    }
  }
  if (!pair) return { results: rawResults, fix: null };

  // refDepth：参照人在 ancestorChain 中的索引（[0]=基准人，[1]=父，[2]=爷爷…）
  // 仅对 descendant-of-anchor（newDown=2，_refBirthDate=null）有意义：
  //   目标在 (upCount-2) 辈，对应的参照人也在 ancestorChain[upCount-2]
  // peer-of-anchor 和 sibling 节点的 _refBirthDate 在 pathFinder 中已设置，不会走到这里
  const refDepth = upCount - 2;

  // 调用方已提供参照人生日时直接收窄（兼容母系路径等参照人不在 ancestorChain 里的场景）
  if (refBirthDate != null) {
    const subject = subjectBirthDate ?? targetBirthDate;
    if (!subject) {
      const who = targetName ? `${targetName}生日未填写` : "目标人生日未填写";
      return { results: rawResults, fix: `multi-result-retained:${who}` };
    }
    const isElder = subject < refBirthDate;
    return {
      results: [isElder ? pair.elderForm : pair.youngerForm],
      fix: "age-disambiguated-vs-ref",
    };
  }

  // 父系路径兜底：从 ancestorChain 取参照人（仅当 _refBirthDate 未提供时使用）
  if (refDepth >= 0) {
    const refPerson = ancestorChain[refDepth];
    const subject = subjectBirthDate ?? targetBirthDate;
    if (!refPerson?.birthDate || !subject) {
      const who = !refPerson?.birthDate
        ? refPerson?.name
          ? `${refPerson.name}生日未填写`
          : "参照人生日未填写"
        : targetName
          ? `${targetName}生日未填写`
          : "目标人生日未填写";
      return { results: rawResults, fix: `multi-result-retained:${who}` };
    }
    const isElder = subject < refPerson.birthDate;
    return {
      results: [isElder ? pair.elderForm : pair.youngerForm],
      fix: getAgeDisambiguationFix(refDepth),
    };
  }

  // 姻亲路径（refDepth < 0）：以基准人主要配偶生日为参照
  if (spouseBirthDate != null) {
    const subject = subjectBirthDate ?? targetBirthDate;
    if (!subject) {
      const who = targetName ? `${targetName}生日未填写` : "目标人生日未填写";
      return { results: rawResults, fix: `multi-result-retained:${who}` };
    }
    const isElder = subject < spouseBirthDate;
    return {
      results: [isElder ? pair.elderForm : pair.youngerForm],
      fix: "age-disambiguated-vs-spouse",
    };
  }

  return { results: rawResults, fix: null };
}

function getAgeDisambiguationFix(depth) {
  if (depth === 0) return "age-disambiguated-self-generation";
  if (depth === 1) return "age-disambiguated-parent-generation";
  if (depth === 2) return "age-disambiguated-grandparent-generation";
  if (depth === 3) return "age-disambiguated-great-grandparent-generation";
  return `age-disambiguated-depth-${depth}-generation`;
}

// ─────────────────────────────────────────────
// 主修正入口
// ─────────────────────────────────────────────
/**
 * 按顺序应用所有修正规则，返回最终的候选列表和修正标记列表。
 *
 * @param {object} internalPath - pathFinder 返回的结构化路径对象
 * @param {string[]} rawResults - relationship.js 原始输出
 * @param {string|null} targetBirthDate
 * @param {Array} ancestorChain
 * @param {string|null} [targetName] - 目标成员姓名（用于生日缺失提示）
 * @param {string|null} [spouseBirthDate] - 基准人主要配偶的生日（用于姻亲大/小收窄）
 * @param {string|null} [targetGender] - 目标成员性别（'male'|'female'|null），用于养子/养女归一化
 * @returns {{ finalResults: string[], appliedFixes: string[] }}
 */
export function applyCorrections(
  internalPath,
  rawResults,
  targetBirthDate,
  ancestorChain,
  targetName,
  spouseBirthDate = null,
  targetGender = null,
) {
  const {
    pathType,
    relationshipText,
    upCount,
    _isAdopted,
    _isStepChild,
    _titleOverride,
    _subjectBirthDate,
    _refBirthDate,
    _altRelationshipText,
  } = internalPath;
  let current = [...rawResults];
  const fixes = [];

  // 0a. 继亲/庶出传统称谓：直接取代词库结果（之后仍会加"前"前缀等）
  if (_titleOverride?.length) {
    current = [..._titleOverride];
    fixes.push("traditional-title");
  }

  // 0. 年龄收窄（在"前"前缀之前，确保可以匹配分歧对字典）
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
      !!_altRelationshipText,
    );
    if (ageResult.fix) {
      current = ageResult.results;
      fixes.push(ageResult.fix);
    }
  }

  // 1. 前姻亲（已离婚的子女/兄弟/父辈配偶）
  if (pathType === "ex-in-law" && current.length > 0) {
    current = current.map((r) => "前" + r);
    fixes.push("ex-in-law");
  }

  // 2. 前妻/前夫
  const exResult = applyExSpouseOverride(pathType, relationshipText, current);
  if (exResult.fix) {
    current = exResult.results;
    fixes.push(exResult.fix);
  }

  // 3. 养子/养女
  if (_isAdopted) {
    const adoptResult = applyAdoptedChildNormalize(
      pathType,
      true,
      current,
      targetGender ?? "male",
    );
    if (adoptResult.fix) {
      current = adoptResult.results;
      fixes.push(adoptResult.fix);
    }
  }

  // 3b. 继子/继女（外来配偶未认领的配偶子女）
  if (_isStepChild) {
    const stepResult = applyStepChildOverride(true, current);
    if (stepResult.fix) {
      current = stepResult.results;
      fixes.push(stepResult.fix);
    }
  }

  // 4. 仍有多候选：标记完整保留
  if (
    current.length > 1 &&
    !fixes.some(
      (f) =>
        f === "multi-result-retained" || f.startsWith("multi-result-retained:"),
    )
  ) {
    fixes.push("multi-result-retained");
  }

  return { finalResults: current, appliedFixes: fixes };
}

/**
 * 从 finalResults 生成 finalTitle。
 * - 空数组 → null
 * - 单值 → 取该值
 * - 多值 → '/' 拼接
 * - pathType='self' → '本人'
 */
export function buildFinalTitle(finalResults, pathType) {
  if (pathType === "self") return "本人";
  if (!finalResults || finalResults.length === 0) return null;
  // 姐姐/妹妹等双路有时映射到同一称呼，去重后再展示
  const unique = [...new Set(finalResults.filter(Boolean))];
  if (unique.length === 0) return null;
  if (unique.length === 1) return unique[0];
  return unique.join(" / ");
}
