import { EdgeStyle } from "./edgeStyles";
import { LayoutMode } from "./layoutModes";

export const Density = Object.freeze({
  DEFAULT: "default",
  POSTER: "poster",
  COMPACT: "compact",
});

export const EdgeTheme = Object.freeze({
  INK: "ink",
  RELATION: "relation",
});

export const ChromeMode = Object.freeze({
  FULL: "full",
  MINIMAL: "minimal",
});

/** 疏密对应的布局度量（FamilyTree 默认值的变体） */
export const DENSITY_METRICS = Object.freeze({
  [Density.DEFAULT]: Object.freeze({
    cardW: 88,
    cardH: 120,
    padX: 6,
    padY: 6,
    siblingGap: 40,
    generationGap: 72,
    spouseGap: 12,
    edgeWidth: 1.2,
    softWidth: 3.2,
  }),
  [Density.POSTER]: Object.freeze({
    cardW: 100,
    cardH: 136,
    padX: 8,
    padY: 8,
    siblingGap: 56,
    generationGap: 96,
    spouseGap: 16,
    edgeWidth: 1.6,
    softWidth: 4.2,
  }),
  [Density.COMPACT]: Object.freeze({
    cardW: 76,
    cardH: 104,
    padX: 4,
    padY: 4,
    siblingGap: 28,
    generationGap: 52,
    spouseGap: 10,
    edgeWidth: 1.0,
    softWidth: 2.4,
  }),
});

/**
 * 具名视图方案（「切换样式」循环顺序）。
 * 后续自定义弹框可编辑此列表或覆盖单项。
 */
export const VIEW_SCHEMES = Object.freeze([
  Object.freeze({
    id: "classic-curve",
    label: "经典曲线",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.CURVE,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    requiresCurrentMember: false,
  }),
  Object.freeze({
    id: "neat-polyline",
    label: "整齐折线",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.POLYLINE,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    requiresCurrentMember: false,
  }),
  Object.freeze({
    id: "genealogy-elbow",
    label: "族谱汇流",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    requiresCurrentMember: false,
  }),
  Object.freeze({
    id: "poster-genealogy",
    label: "海报族谱",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.POSTER,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    requiresCurrentMember: false,
  }),
  Object.freeze({
    id: "relation-color",
    label: "关系着色",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.RELATION,
    chrome: ChromeMode.FULL,
    requiresCurrentMember: false,
  }),
  Object.freeze({
    id: "compact-read",
    label: "精简阅读",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.COMPACT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.MINIMAL,
    requiresCurrentMember: false,
  }),
  Object.freeze({
    id: "horizontal-elbow",
    label: "横向展开",
    layoutMode: LayoutMode.HORIZONTAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    requiresCurrentMember: false,
  }),
]);

export const DEFAULT_VIEW_SCHEME_ID = VIEW_SCHEMES[0].id;

const SCHEME_MAP = Object.freeze(
  Object.fromEntries(VIEW_SCHEMES.map((s) => [s.id, s])),
);

export function getViewScheme(id) {
  return SCHEME_MAP[id] ?? SCHEME_MAP[DEFAULT_VIEW_SCHEME_ID];
}

export function isValidViewSchemeId(id) {
  return Boolean(SCHEME_MAP[id]);
}

export function findSchemeIndexById(id) {
  return VIEW_SCHEMES.findIndex((s) => s.id === id);
}

/** 兼容旧持久化：仅有 layout+edge 时粗匹配到方案 */
export function findSchemeByLayoutEdge(layoutMode, edgeStyle) {
  const edge = edgeStyle === EdgeStyle.AUTO ? EdgeStyle.CURVE : edgeStyle;
  return (
    VIEW_SCHEMES.find(
      (s) =>
        s.layoutMode === layoutMode &&
        s.edgeStyle === edge &&
        s.density === Density.DEFAULT &&
        s.edgeTheme === EdgeTheme.INK &&
        s.chrome === ChromeMode.FULL,
    ) ?? null
  );
}

export function getDensityMetrics(density) {
  return DENSITY_METRICS[density] ?? DENSITY_METRICS[Density.DEFAULT];
}
