/**
 * V3 亲属称呼算法主入口
 *
 * 对外导出（接口与 V2 保持一致）：
 *   buildContext(baseId, members, relationships) → 预处理上下文
 *   calcTitle(baseId, targetId, context, mode)   → 单人 UIResult
 *   calcAllTitles(baseId, members, relationships, mode) → Map<id, UIResult>
 *
 * ── 流水线阶段 ────────────────────────────────────────────────────────
 *   1. buildIndexes     — 原始数据 → 查询索引
 *   2. findPaths        — 血亲 BFS，产出 Map<targetId, PathObject>
 *   3. callRelationship — PathObject → relationship.js 原始称呼候选
 *   4. applyCorrections — 末端修正（前妻/养子/年龄收窄）
 *   5. buildUIResult    — 组装 UI 返回结构
 */

import {
    ACTIVE_SPOUSE_TYPES,
    CHILD_FIRST_TYPES,
    PARENT_FIRST_TYPES,
} from "../../config/relationTypes.js";
import { buildAncestorChain } from "./anchorFinder.js";
import { buildEmptyUIResult, buildUIResult } from "./debugOutput.js";
import { buildIndexes } from "./indexBuilder.js";
import { findPaths } from "./pathFinder.js";
import { callRelationship } from "./relationshipCaller.js";
import { applyCorrections, buildFinalTitle } from "./resultCorrector.js";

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
 * @param {string}        [mode='default'] - 'default' | 'guangdong' | 'north'
 * @returns {object} UIResult
 */
export function calcTitle(baseId, targetId, context, mode = "default") {
  const { indexes, pathMap, ancestorChain, baseSex, members, relationships } =
    context;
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
    return buildEmptyUIResult(targetMember, "不可达（无血亲路径）");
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
    mode,
    spouseBirthDate,
  );

  // 对外来配偶，附加亲生子女列表
  if (targetMember.isSpouseMember) {
    result.biologicalChildren = _resolveBiologicalChildren(
      targetMember,
      members,
      relationships,
      memberById,
    );
  }

  return result;
}

// ─────────────────────────────────────────────
// 内部：计算外来配偶的亲生子女列表
// ─────────────────────────────────────────────

/**
 * 计算外来配偶的亲生子女。
 * 若 biologicalChildIds 非空，直接返回该列表对应的成员。
 * 否则（默认规则）：取存续配偶旗下所有子女，减去被其他外来配偶显式认领的子女。
 */
function _resolveBiologicalChildren(
  targetMember,
  members,
  relationships,
  memberById,
) {
  const memberId = targetMember.id;
  const explicit = targetMember.biologicalChildIds ?? [];

  if (explicit.length > 0) {
    return explicit.map((id) => memberById.get(id)).filter(Boolean);
  }

  // 找存续配偶（主线人物）
  const activeSpouseIds = [];
  for (const r of relationships) {
    if (!ACTIVE_SPOUSE_TYPES.has(r.relationType)) continue;
    if (r.memberId === memberId) activeSpouseIds.push(r.relatedId);
    else if (r.relatedId === memberId) activeSpouseIds.push(r.memberId);
  }

  // 收集这些配偶的子女（兼容两种落库方向）
  const childIds = new Set();
  const activeSpouseSet = new Set(activeSpouseIds);
  for (const r of relationships) {
    if (PARENT_FIRST_TYPES.has(r.relationType)) {
      // memberId=父辈, relatedId=子辈
      if (activeSpouseSet.has(r.memberId)) childIds.add(r.relatedId);
    } else if (CHILD_FIRST_TYPES.has(r.relationType)) {
      // memberId=子辈, relatedId=父辈
      if (activeSpouseSet.has(r.relatedId)) childIds.add(r.memberId);
    }
  }

  // 减去被其他外来配偶显式认领的子女
  const claimedByOther = new Set();
  for (const m of members) {
    if (!m.isSpouseMember) continue;
    if (m.id === memberId) continue;
    for (const cid of m.biologicalChildIds ?? []) {
      claimedByOther.add(cid);
    }
  }

  return [...childIds]
    .filter((id) => !claimedByOther.has(id))
    .map((id) => memberById.get(id))
    .filter(Boolean);
}

// ─────────────────────────────────────────────
// 内部：执行流水线阶段 3-5
// ─────────────────────────────────────────────

function _finalize(
  targetMember,
  internalPath,
  ancestorChain,
  baseSex,
  mode,
  spouseBirthDate = null,
) {
  const { pathType, relationshipText, _altRelationshipText } = internalPath;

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

  // _altRelationshipText 存在：双路调用 relationship.js，结果有序 [年长, 年幼]
  let rawResults;
  if (_altRelationshipText && relationshipText) {
    const elderR = callRelationship(relationshipText, baseSex, mode);
    const youngerR = callRelationship(_altRelationshipText, baseSex, mode);
    rawResults = [elderR[0], youngerR[0]].filter(Boolean);
  } else if (relationshipText) {
    rawResults = callRelationship(relationshipText, baseSex, mode);
  } else {
    rawResults = [];
  }

  const { finalResults, appliedFixes } = applyCorrections(
    internalPath,
    rawResults,
    targetMember.birthDate ?? null,
    ancestorChain,
    targetMember.name ?? null,
    spouseBirthDate,
    targetMember.gender ?? null,
  );
  const finalTitle = buildFinalTitle(finalResults, pathType);
  const result = buildUIResult(
    targetMember,
    internalPath,
    rawResults,
    finalResults,
    appliedFixes,
    baseSex,
    finalTitle,
  );
  if (!finalTitle && relationshipText) {
    result.unreachableReason = "关系路径超出称呼库支持范围";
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
 * @param {string}         [mode='default']
 * @returns {Map<string|number, object>}
 */
export function calcAllTitles(
  baseId,
  members,
  relationships,
  mode = "default",
) {
  const context = buildContext(baseId, members, relationships);
  const result = new Map();
  for (const member of members) {
    result.set(member.id, calcTitle(baseId, member.id, context, mode));
  }
  return result;
}
