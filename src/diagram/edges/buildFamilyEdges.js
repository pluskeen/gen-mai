import { EdgeStyle } from "../../config/edgeStyles";
import { ADOPTED_TYPES } from "../../config/relationTypes";
import { collectUnitLinks } from "./unitAdjacency";
import { routeCurve } from "./routers/curve";
import { computeBusCoord, routeElbow } from "./routers/elbow";
import { routePolyline } from "./routers/polyline";

function resolveStyle(edgeStyle) {
  return edgeStyle === EdgeStyle.AUTO ? EdgeStyle.CURVE : edgeStyle;
}

function routePath(source, target, layoutMode, edgeStyle, busCoord) {
  const resolvedStyle = resolveStyle(edgeStyle);

  if (resolvedStyle === EdgeStyle.ELBOW) {
    return routeElbow(source, target, layoutMode, busCoord);
  }

  if (resolvedStyle === EdgeStyle.POLYLINE) {
    return routePolyline(source, target, layoutMode);
  }

  return routeCurve(source, target, layoutMode);
}

/** 同父多子时预计算共用总线坐标，形成汇流横梁 */
function buildBusCoordsBySource(links, unitMap, layoutMode, edgeStyle) {
  if (resolveStyle(edgeStyle) !== EdgeStyle.ELBOW) return new Map();

  const childrenBySource = new Map();
  for (const link of links) {
    const source = unitMap.get(link.sourceId);
    const target = unitMap.get(link.targetId);
    if (!source || !target) continue;
    if (!childrenBySource.has(link.sourceId)) childrenBySource.set(link.sourceId, []);
    childrenBySource.get(link.sourceId).push(target);
  }

  const busBySource = new Map();
  for (const [sourceId, targets] of childrenBySource) {
    const source = unitMap.get(sourceId);
    busBySource.set(sourceId, computeBusCoord(source, targets, layoutMode));
  }
  return busBySource;
}

export function buildFamilyEdges({
  layoutUnits,
  relationships,
  layoutMode,
  edgeStyle = EdgeStyle.AUTO,
  highlightedEdgeKeys = null,
}) {
  if (!layoutUnits?.length) return [];

  const { unitMap, links } = collectUnitLinks(layoutUnits, relationships ?? []);
  const busBySource = buildBusCoordsBySource(links, unitMap, layoutMode, edgeStyle);

  return links
    .map((link) => {
      const source = unitMap.get(link.sourceId);
      const target = unitMap.get(link.targetId);
      if (!source || !target) return null;

      const isAdopted = ADOPTED_TYPES.has(link.relationType);
      const isHighlighted = highlightedEdgeKeys ? highlightedEdgeKeys.has(link.key) : false;
      const busCoord = busBySource.get(link.sourceId) ?? null;

      return {
        id: link.id,
        key: link.key,
        d: routePath(source, target, layoutMode, edgeStyle, busCoord),
        stroke: isAdopted ? "var(--gm-relation, #5f7d72)" : "var(--gm-ink-line, #8a939c)",
        softStroke: isAdopted
          ? "rgba(95, 125, 114, 0.28)"
          : "var(--gm-ink-line-soft, #a8b0b8)",
        width: 1.2,
        softWidth: 3.2,
        dash: isAdopted ? "5 3" : undefined,
        arrow: true,
        markerId: isAdopted ? "arr-adopted" : "arr",
        isHighlighted,
      };
    })
    .filter(Boolean);
}
