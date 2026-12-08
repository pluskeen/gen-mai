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

export const BranchMode = Object.freeze({
  FULL: "full",
  DIRECT: "direct",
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
    /** 卡片内头像 / 字号相对默认的倍率 */
    contentScale: 1,
  }),
  [Density.POSTER]: Object.freeze({
    cardW: 112,
    cardH: 152,
    padX: 10,
    padY: 10,
    siblingGap: 56,
    generationGap: 96,
    spouseGap: 18,
    edgeWidth: 1.6,
    softWidth: 4.2,
    contentScale: 1.22,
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
    contentScale: 0.88,
  }),
});

/**
 * 具名视图方案（「切换样式」循环顺序）。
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
    branchMode: BranchMode.FULL,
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
    branchMode: BranchMode.FULL,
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
    branchMode: BranchMode.FULL,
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
    branchMode: BranchMode.FULL,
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
    branchMode: BranchMode.FULL,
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
    branchMode: BranchMode.FULL,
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
    branchMode: BranchMode.FULL,
    requiresCurrentMember: false,
  }),
  Object.freeze({
    id: "ego-center",
    label: "本人中心",
    layoutMode: LayoutMode.EGO,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    branchMode: BranchMode.FULL,
    requiresCurrentMember: true,
  }),
  Object.freeze({
    id: "direct-line",
    label: "直系优先",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    branchMode: BranchMode.DIRECT,
    requiresCurrentMember: true,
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

export function getDensityMetrics(density) {
  return DENSITY_METRICS[density] ?? DENSITY_METRICS[Density.DEFAULT];
}

/**
 * 按树方向取卡片度量。
 * 纵向树用竖卡；横向树用横卡（配偶在单元内纵向叠放）。
 */
export function getOrientedCardMetrics(density, { landscape = false } = {}) {
  const base = getDensityMetrics(density);
  if (!landscape) {
    return {
      ...base,
      landscape: false,
    };
  }
  const s = base.contentScale ?? 1;
  return {
    ...base,
    landscape: true,
    cardW: Math.round(152 * s),
    cardH: Math.round(64 * s),
    padX: Math.max(6, Math.round(base.padX * 1.1)),
    padY: Math.max(6, Math.round(base.padY * 1.1)),
    spouseGap: Math.max(8, Math.round(10 * s)),
  };
}
