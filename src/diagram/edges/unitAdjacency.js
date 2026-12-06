import { ADOPTED_TYPES, CHILD_TYPES } from "../../config/relationTypes";
import { attrsOf, parentChildOf } from "../../domain/unionAttrs";

/**
 * 亲子线在父单元内的出线锚点（相对单元左缘）：
 *   另一方在同一单元内 -> 该对夫妻两卡中点
 *   另一方不详 (null)  -> 父/母本人卡片中心
 *   未标注 / 不在单元内 -> undefined（沿用整组卡片中心）
 */
function coupleAnchorX(rel, parentMId, sourceUnit) {
  const centers = sourceUnit?.cardCenters;
  if (!centers?.length) return undefined;
  const attrs = attrsOf(rel);
  if (!("otherParentId" in attrs)) return undefined;
  const idx = (id) => sourceUnit.cards.findIndex((c) => c.id === id);
  const parentIdx = idx(parentMId);
  if (parentIdx < 0) return undefined;
  if (attrs.otherParentId == null) return centers[parentIdx];
  const otherIdx = idx(attrs.otherParentId);
  if (otherIdx < 0) return undefined;
  return (centers[parentIdx] + centers[otherIdx]) / 2;
}

export function collectUnitLinks(layoutUnits, relationships) {
  const unitMap = new Map(layoutUnits.map((u) => [u.id, u]));
  const memberToUnit = new Map();

  for (const u of layoutUnits) {
    for (const c of u.cards) memberToUnit.set(c.id, u.id);
  }

  const links = [];
  const dedup = new Set();

  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType)) continue;

    const { parentId: parentMId, childId: childMId } = parentChildOf(r);

    const sourceId = memberToUnit.get(parentMId);
    const targetId = memberToUnit.get(childMId);
    if (!sourceId || !targetId || sourceId === targetId) continue;

    const key = `${sourceId}->${targetId}`;
    if (dedup.has(key)) {
      // 同单元对若另有收养关系，升级为收养（供关系着色）
      const existing = links.find((l) => l.key === key);
      if (existing && ADOPTED_TYPES.has(r.relationType)) {
        existing.relationType = r.relationType;
      }
      continue;
    }
    dedup.add(key);

    links.push({
      id: String(r.id ?? key),
      key,
      sourceId,
      targetId,
      relationType: r.relationType,
      sourceAnchorX: coupleAnchorX(r, parentMId, unitMap.get(sourceId)),
    });
  }

  return { unitMap, memberToUnit, links };
}

export function buildUnitAdjacency({ layoutUnits, relationships }) {
  const { memberToUnit, links } = collectUnitLinks(layoutUnits ?? [], relationships ?? []);
  const adj = new Map();

  for (const { sourceId, targetId } of links) {
    if (!adj.has(sourceId)) adj.set(sourceId, new Set());
    if (!adj.has(targetId)) adj.set(targetId, new Set());
    adj.get(sourceId).add(targetId);
    adj.get(targetId).add(sourceId);
  }

  return { adj, memberToUnit };
}
