import { CHILD_TYPES } from "../../config/relationTypes";
import { attrsOf, parentChildOf } from "../../domain/unionAttrs";
import { collectUnitLinks } from "./unitAdjacency";

/**
 * 悬停「配偶卡」（同单元内非主人的成员）时，高亮该配偶作为父母的全部亲子线。
 * 单元是按主人聚合的，同一单元内所有子女线都从整组中心出线；这里按配偶本人过滤，
 * 只点亮属于这位配偶的子女，其余线由卡片层的 dimmed 逻辑淡化。
 * 非配偶卡（主人本人或不在任何单元中）返回 null。
 */
export function findSpouseChildHighlight({
  layoutUnits,
  relationships,
  hoveredMemberId,
  hoveredUnitId = null,
}) {
  if (!hoveredMemberId) return null;

  const { memberToUnit } = collectUnitLinks(layoutUnits ?? [], relationships ?? []);
  const unitId = hoveredUnitId ?? memberToUnit.get(hoveredMemberId);
  if (!unitId || unitId === hoveredMemberId) return null;

  const edgeKeys = new Set();
  const childIds = new Set();
  for (const r of relationships ?? []) {
    if (!CHILD_TYPES.has(r.relationType)) continue;
    const { parentId, childId } = parentChildOf(r);
    // 子女归属配偶有两种写法：亲子边直接以配偶为父母，或以主人为父母并在 attrs.otherParentId 上记配偶
    const belongs = parentId === hoveredMemberId || attrsOf(r).otherParentId === hoveredMemberId;
    if (!belongs) continue;

    // 亲子线从父母所在的单元出线；同单元内的配偶与主人共用同一个出发单元
    const sourceId = memberToUnit.get(parentId);
    const targetId = memberToUnit.get(childId);
    if (!sourceId || !targetId || sourceId === targetId) continue;

    edgeKeys.add(`${sourceId}->${targetId}`);
    childIds.add(childId);
  }

  if (!childIds.size) return null;
  return {
    edgeKeys,
    pathMemberIds: new Set([hoveredMemberId, ...childIds]),
    pathNames: [],
  };
}

/**
 * 悬停高亮的优先级：有本人基准（选中态）时只走「本人 → 悬停卡」的路径高亮，
 * 不再叠加配偶子女高亮；未选中（浏览态）时才用配偶子女高亮。
 * 两者语义无关（一条是到我这里的路径，一条是这张卡名下的子女），同时亮会互相干扰。
 */
export function resolveHoverHighlight({ pathInfo, spouseInfo, currentMemberId }) {
  if (currentMemberId) return pathInfo ?? null;
  return mergeHighlight(pathInfo, spouseInfo);
}

/** 合并两份高亮信息（路径高亮 + 配偶子女高亮），任一为空时返回另一份 */
export function mergeHighlight(a, b) {
  if (!a) return b ?? null;
  if (!b) return a;
  return {
    edgeKeys: new Set([...a.edgeKeys, ...b.edgeKeys]),
    pathMemberIds: new Set([...a.pathMemberIds, ...b.pathMemberIds]),
    pathNames: a.pathNames,
  };
}
