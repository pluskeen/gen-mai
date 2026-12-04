import { EdgeStyle } from "../../config/edgeStyles";
import { ADOPTED_TYPES } from "../../config/relationTypes";
import { collectUnitLinks } from "./unitAdjacency";
import { routeCurve } from "./routers/curve";
import { routePolyline } from "./routers/polyline";

function routePath(source, target, layoutMode, edgeStyle) {
  const resolvedStyle = edgeStyle === EdgeStyle.AUTO ? EdgeStyle.CURVE : edgeStyle;

  if (resolvedStyle === EdgeStyle.POLYLINE) {
    return routePolyline(source, target, layoutMode);
  }

  return routeCurve(source, target, layoutMode);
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

  return links
    .map((link) => {
      const source = unitMap.get(link.sourceId);
      const target = unitMap.get(link.targetId);
      if (!source || !target) return null;

      const isAdopted = ADOPTED_TYPES.has(link.relationType);
      const isHighlighted = highlightedEdgeKeys ? highlightedEdgeKeys.has(link.key) : false;

      return {
        id: link.id,
        key: link.key,
        d: routePath(source, target, layoutMode, edgeStyle),
        stroke: isAdopted ? "#6a7d76" : "#8a939c",
        width: 1.2,
        dash: isAdopted ? "5 3" : undefined,
        arrow: true,
        markerId: isAdopted ? "arr-adopted" : "arr",
        isHighlighted,
      };
    })
    .filter(Boolean);
}
