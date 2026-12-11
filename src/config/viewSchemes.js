import { EdgeStyle } from "./edgeStyles";
import { LayoutMode } from "./layoutModes";

export const Density = Object.freeze({
  DEFAULT: "default",
  POSTER: "poster",
  COMPACT: "compact",
  AIRY: "airy",
});

export const EdgeTheme = Object.freeze({
  INK: "ink",
  RELATION: "relation",
});

export const ChromeMode = Object.freeze({
  FULL: "full",
  MINIMAL: "minimal",
});

/** 卡片视觉：竖卡 / 横名条 / 印章风 / 丹青笺 */
export const CardStyle = Object.freeze({
  PORTRAIT: "portrait",
  NAMEPLATE: "nameplate",
  SEAL: "seal",
  DANQING: "danqing",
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
  /** 青笺留白：比默认疏、比海报克制 */
  [Density.AIRY]: Object.freeze({
    cardW: 96,
    cardH: 130,
    padX: 8,
    padY: 8,
    siblingGap: 56,
    generationGap: 92,
    spouseGap: 16,
    edgeWidth: 1.1,
    softWidth: 3.0,
    contentScale: 1.08,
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
    cardStyle: CardStyle.PORTRAIT,
  }),
  Object.freeze({
    id: "neat-polyline",
    label: "整齐折线",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.POLYLINE,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    cardStyle: CardStyle.PORTRAIT,
  }),
  Object.freeze({
    id: "genealogy-elbow",
    label: "族谱汇流",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    cardStyle: CardStyle.PORTRAIT,
  }),
  Object.freeze({
    id: "relation-color",
    label: "关系着色",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.RELATION,
    chrome: ChromeMode.FULL,
    cardStyle: CardStyle.PORTRAIT,
  }),
  Object.freeze({
    id: "seal-roster",
    label: "印章名册",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    cardStyle: CardStyle.SEAL,
  }),
  Object.freeze({
    id: "airy-scroll",
    label: "青笺留白",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.AIRY,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    cardStyle: CardStyle.PORTRAIT,
  }),
  Object.freeze({
    id: "danqing-card",
    label: "丹青笺",
    layoutMode: LayoutMode.VERTICAL,
    edgeStyle: EdgeStyle.CURVE,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    cardStyle: CardStyle.DANQING,
  }),
  Object.freeze({
    id: "horizontal-elbow",
    label: "横向展开",
    layoutMode: LayoutMode.HORIZONTAL,
    edgeStyle: EdgeStyle.ELBOW,
    density: Density.DEFAULT,
    edgeTheme: EdgeTheme.INK,
    chrome: ChromeMode.FULL,
    cardStyle: CardStyle.NAMEPLATE,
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
 * 按树方向 / 卡片样式取卡片度量。
 * 纵向树用竖卡；横向树或横名条用横卡（配偶在单元内的叠放仍由树方向决定）。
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
