import { EdgeStyle } from "../../config/edgeStyles";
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

/** 亲子边统一实线；收养不再单独虚线 / 换色 */
function paintEdge(edgeTheme) {
  if (edgeTheme === EdgeTheme.RELATION) {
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
  /** 预览态：待新增 / 变化 / 待删除的关系 id 集合（§8.3.1） */
  previewEdgeIds = null,
}) {
  if (!layoutUnits?.length) return [];

  const { unitMap, links } = collectUnitLinks(layoutUnits, relationships ?? []);
  const busBySource = buildBusCoordsBySource(links, unitMap, layoutMode, edgeStyle);
  // 预览：删除中的边用更浅的虚线，便于和新增区分
  const previewRemovedIds = previewEdgeIds?.removed ?? null;
  const previewChangedIds = previewEdgeIds?.changed ?? null;
  const previewAddedIds = previewEdgeIds?.added ?? null;
  const hasPreview = Boolean(previewRemovedIds?.size || previewChangedIds?.size || previewAddedIds?.size);

  return links
    .map((link) => {
      const source = unitMap.get(link.sourceId);
      const target = unitMap.get(link.targetId);
      if (!source || !target) return null;

      const isHighlighted = highlightedEdgeKeys ? highlightedEdgeKeys.has(link.key) : false;
      const busCoord = busBySource.get(link.sourceId) ?? null;
      const paint = paintEdge(edgeTheme);

      // 预览标记按关系 id 判定（link.id 取自关系 id）
      let previewState = null;
      if (hasPreview) {
        if (previewRemovedIds?.has(link.id)) previewState = "removed";
        else if (previewChangedIds?.has(link.id)) previewState = "changed";
        else if (previewAddedIds?.has(link.id)) previewState = "added";
      }

      return {
        id: link.id,
        key: link.key,
        d: routePath(source, target, layoutMode, edgeStyle, busCoord),
        stroke: paint.stroke,
        softStroke: paint.softStroke,
        width: edgeWidth,
        softWidth,
        dash: paint.dash ?? (previewState ? "5 4" : undefined),
        arrow: true,
        markerId: paint.markerId,
        isHighlighted,
        previewState,
      };
    })
    .filter(Boolean);
}
