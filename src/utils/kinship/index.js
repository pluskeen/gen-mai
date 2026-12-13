/**
 * 亲属称呼算法入口（kinship）。
 *
 * 导出：
 *   buildContext(baseId, members, relationships) → 预处理上下文
 *   calcTitle(baseId, targetId, context, titleAliases)   → 单人 UIResult
 *   calcAllTitles(baseId, members, relationships, titleAliases) → Map<id, UIResult>
 *
 * 流水线：buildIndexes → findPaths → lookupTitles → applyCorrections → buildUIResult
 */

import { ACTIVE_SPOUSE_TYPES, CHILD_TYPES } from "../../config/relationTypes.js";
import { buildAncestorChain } from "./anchorFinder.js";
import { buildEmptyUIResult, buildUIResult } from "./uiResult.js";
import { buildIndexes } from "./indexBuilder.js";
import { findPaths } from "./pathFinder.js";
import { lookupTitles } from "./lookup.js";
import { resolveDisplay } from "./resolveDisplay.js";
import { applyCorrections, buildFinalTitle } from "./resultCorrector.js";
import { halfSiblingTag, originTags } from "./stepFamily.js";

// ─────────────────────────────────────────────
// 阶段 1-2：预处理上下文
// ─────────────────────────────────────────────

/**
 * 预处理基准人所需的全部索引与路径表。
 * 结果可缓存并复用于多次 calcTitle 调用（同一基准人）。
 *
 * @param {string|number} baseId
 * @param {Array<object>} members
 * @param {Array<object>} relationships
 * @returns {object} context
 */
export function buildContext(baseId, members, relationships) {
  const indexes = buildIndexes(members, relationships);
  const pathMap = findPaths(baseId, indexes);
  const ancestorChain = buildAncestorChain(
    baseId,
    indexes.parentsByChildId,
    indexes.memberById,
  );
  const baseMember = indexes.memberById.get(baseId);
  const baseSex = baseMember?.gender === "male" ? 1 : 0;

  return {
    baseId,
    indexes,
    pathMap,
    ancestorChain,
    baseSex,
    baseMember,
    members,
    relationships,
  };
}

// ─────────────────────────────────────────────
// 阶段 3-5：计算单个目标人称呼
// ─────────────────────────────────────────────

/**
 * 计算 targetId 相对于 baseId 的称呼，返回 UIResult。
 *
 * @param {string|number} baseId
 * @param {string|number} targetId
 * @param {object}        context   - buildContext 的返回值
 * @param {Record<string, string>} [titleAliases={}]
 * @returns {object} UIResult
 */
export function calcTitle(baseId, targetId, context, titleAliases = {}) {
  const { indexes, pathMap, ancestorChain, baseSex, relationships } = context;
  const { memberById, activeSpousesByMemberId } = indexes;

  const targetMember = memberById.get(targetId);
  if (!targetMember) {
    return buildEmptyUIResult({
      id: targetId,
      name: null,
      gender: null,
      birthDate: null,
    });
  }

  const internalPath = pathMap.get(targetId);
  if (!internalPath) {
    return buildEmptyUIResult(targetMember, "关系路径走不通（图中找不到连到本人的血缘或婚姻链）");
  }

  // 基准人的主要存续配偶生日（用于姻亲年龄收窄）
  const primarySpouseId = activeSpousesByMemberId.get(baseId)?.[0] ?? null;
  const spouseBirthDate = primarySpouseId
    ? (memberById.get(primarySpouseId)?.birthDate ?? null)
    : null;

  const result = _finalize(
    targetMember,
    internalPath,
    ancestorChain,
    baseSex,
    titleAliases,
    spouseBirthDate,
  );

  result.tags = _collectTags(baseId, targetId, internalPath, indexes);

  // 对外来配偶，附加亲生子女列表
  if (targetMember.isSpouseMember) {
    result.biologicalChildren = _resolveBiologicalChildren(
      targetMember,
      relationships,
      memberById,
      indexes,
    );
  }

  return result;
}

// ─────────────────────────────────────────────
// 内部：称谓标签（婚序 / 同父异母 / 出身）
// ─────────────────────────────────────────────

function _collectTags(baseId, targetId, internalPath, indexes) {
  const tags = [...(internalPath._tags ?? [])];
  if (internalPath.pathType === "self") return tags;
  if (internalPath.pathType === "sibling") {
    const half = halfSiblingTag(indexes, baseId, targetId);
    if (half) tags.push(half);
  }
  tags.push(...originTags(indexes, targetId));
  const seen = new Set();
  return tags.filter((t) => (seen.has(t.text) ? false : seen.add(t.text)));
}

// ─────────────────────────────────────────────
// 内部：计算外来配偶的亲生子女列表
// ─────────────────────────────────────────────

/**
 * 计算外来配偶的亲生子女。
 * 亲子边写明另一方（attrs.otherParentId）是该配偶的，以此为准；
 * 一个都没有时，取其存续配偶名下另一方尚未确认的子女。
 */
function _resolveBiologicalChildren(targetMember, relationships, memberById, indexes) {
  const memberId = targetMember.id;
  const links = indexes?.parentLinksByChild ?? new Map();

  const byAttrs = [];
  for (const [childId, childLinks] of links) {
    if (childLinks.some((l) => l.hasOther && l.otherParentId === memberId)) {
      const child = memberById.get(childId);
      if (child) byAttrs.push(child);
    }
  }
  if (byAttrs.length > 0) return byAttrs;

  const activeSpouseSet = new Set();
  for (const r of relationships) {
    if (!ACTIVE_SPOUSE_TYPES.has(r.relationType)) continue;
    if (r.memberId === memberId) activeSpouseSet.add(r.relatedId);
    else if (r.relatedId === memberId) activeSpouseSet.add(r.memberId);
  }

  const childIds = new Set();
  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType) || !activeSpouseSet.has(r.memberId)) continue;
    const link = (links.get(r.relatedId) ?? []).find((l) => l.parentId === r.memberId);
    if (!link?.hasOther) childIds.add(r.relatedId);
  }
  return [...childIds].map((id) => memberById.get(id)).filter(Boolean);
}

// ─────────────────────────────────────────────
// 内部：执行流水线阶段 3-5
// ─────────────────────────────────────────────

function _finalize(
  targetMember,
  internalPath,
  ancestorChain,
  baseSex,
  titleAliases = {},
  spouseBirthDate = null,
) {
  const { pathType, relationCode, altRelationCode, rank } = internalPath;

  if (pathType === "self") {
    return buildUIResult(
      targetMember,
      internalPath,
      [],
      ["本人"],
      [],
      baseSex,
      "本人",
    );
  }

  const lookupOpts = { rank: rank ?? null };
  let standardTitles = [];
  const lexiconFixes = [];

  if (relationCode) {
    const primary = lookupTitles(relationCode, lookupOpts);
    standardTitles = [...primary.standardTitles];
    lexiconFixes.push(...primary.fixes);

    if (altRelationCode) {
      const alt = lookupTitles(altRelationCode, lookupOpts);
      standardTitles = [primary.standardTitles[0], alt.standardTitles[0]].filter(
        Boolean,
      );
      if (!standardTitles.length) {
        standardTitles = [...primary.standardTitles];
      }
    }
  }

  const { finalResults, appliedFixes } = applyCorrections(
    internalPath,
    standardTitles,
    targetMember.birthDate ?? null,
    ancestorChain,
    targetMember.name ?? null,
    spouseBirthDate,
  );
  const allFixes = [...lexiconFixes, ...appliedFixes];
  let displayTitle =
    resolveDisplay(relationCode, rank ?? null, titleAliases, finalResults) ??
    buildFinalTitle(finalResults, pathType);
  if (displayTitle != null && typeof displayTitle !== "string") {
    displayTitle = buildFinalTitle(finalResults, pathType);
  }
  const result = buildUIResult(
    targetMember,
    internalPath,
    standardTitles,
    finalResults,
    allFixes,
    baseSex,
    displayTitle,
  );
  result.relationCode = relationCode ?? null;
  result.rank = rank ?? null;
  if (!displayTitle && relationCode) {
    // 关系算得出来，只是这个词库里没有对应的通行叫法。
    // 这与「路径走不通」是两回事，文案必须区分，否则会被当成系统故障。
    result.unreachableReason = "这类关系没有通行的称呼";
  }
  return result;
}

// ─────────────────────────────────────────────
// 批量计算
// ─────────────────────────────────────────────

/**
 * 计算 baseId 对家谱中所有其他成员的称呼，返回 Map<memberId, UIResult>。
 *
 * @param {string|number}  baseId
 * @param {Array<object>}  members
 * @param {Array<object>}  relationships
 * @param {Record<string, string>} [titleAliases={}]
 * @returns {Map<string|number, object>}
 */
export function calcAllTitles(
  baseId,
  members,
  relationships,
  titleAliases = {},
) {
  const context = buildContext(baseId, members, relationships);
  const result = new Map();
  for (const member of members) {
    result.set(member.id, calcTitle(baseId, member.id, context, titleAliases));
  }
  return result;
}
