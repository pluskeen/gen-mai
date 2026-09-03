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
        stroke: isAdopted ? "#5a8f82" : "#7096b5",
        width: 1.5,
        dash: isAdopted ? "6 3" : undefined,
        arrow: true,
        markerId: isAdopted ? "arr-adopted" : "arr",
        isHighlighted,
      };
    })
    .filter(Boolean);
}
