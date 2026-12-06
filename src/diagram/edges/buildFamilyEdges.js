import { EdgeStyle } from "../../config/edgeStyles";
import { ADOPTED_TYPES } from "../../config/relationTypes";
import { LayoutMode } from "../../config/layoutModes";
import { EdgeTheme } from "../../config/viewSchemes";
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

function paintEdge(isAdopted, edgeTheme) {
  if (isAdopted) {
    return {
      stroke: "var(--gm-relation, #5f7d72)",
      softStroke: "rgba(95, 125, 114, 0.28)",
      markerId: "arr-adopted",
      dash: "5 3",
    };
  }

  if (edgeTheme === EdgeTheme.RELATION) {
    // 血亲：偏墨赭，与收养青绿、婚姻短线青灰拉开
    return {
      stroke: "var(--gm-path, #9a6b3f)",
      softStroke: "var(--gm-path-soft, rgba(154, 107, 63, 0.2))",
      markerId: "arr-blood",
      dash: undefined,
    };
  }

  return {
    stroke: "var(--gm-ink-line, #8a939c)",
    softStroke: "var(--gm-ink-line-soft, #a8b0b8)",
    markerId: "arr",
    dash: undefined,
  };
}

export function buildFamilyEdges({
  layoutUnits,
  relationships,
  layoutMode,
  edgeStyle = EdgeStyle.AUTO,
  edgeTheme = EdgeTheme.INK,
  edgeWidth = 1.2,
  softWidth = 3.2,
  highlightedEdgeKeys = null,
}) {
  if (!layoutUnits?.length) return [];

  const { unitMap, links } = collectUnitLinks(layoutUnits, relationships ?? []);
  const busBySource = buildBusCoordsBySource(links, unitMap, layoutMode, edgeStyle);

  return links
    .map((link) => {
      const baseSource = unitMap.get(link.sourceId);
      const target = unitMap.get(link.targetId);
      if (!baseSource || !target) return null;
      // 纵向布局下，亲子线从对应夫妻的中点出线；横向布局沿用整组锚点
      const source =
        layoutMode !== LayoutMode.HORIZONTAL && link.sourceAnchorX !== undefined
          ? { ...baseSource, coupleCX: link.sourceAnchorX }
          : baseSource;

      const isAdopted = ADOPTED_TYPES.has(link.relationType);
      const isHighlighted = highlightedEdgeKeys ? highlightedEdgeKeys.has(link.key) : false;
      const busCoord = busBySource.get(link.sourceId) ?? null;
      const paint = paintEdge(isAdopted, edgeTheme);

      return {
        id: link.id,
        key: link.key,
        d: routePath(source, target, layoutMode, edgeStyle, busCoord),
        stroke: paint.stroke,
        softStroke: paint.softStroke,
        width: edgeWidth,
        softWidth,
        dash: paint.dash,
        arrow: true,
        markerId: paint.markerId,
        isHighlighted,
      };
    })
    .filter(Boolean);
}
