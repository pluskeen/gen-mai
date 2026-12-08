import { describe, expect, it } from "vitest";
import { EdgeStyle } from "../../src/config/edgeStyles";
import {
  Density,
  EdgeTheme,
  findSchemeIndexById,
  getDensityMetrics,
  getOrientedCardMetrics,
  getViewScheme,
  VIEW_SCHEMES,
} from "../../src/config/viewSchemes";

describe("viewSchemes", () => {
  it("具名方案数量与顺序稳定", () => {
    expect(VIEW_SCHEMES).toHaveLength(9);
    expect(VIEW_SCHEMES.map((s) => s.id)).toEqual([
      "classic-curve",
      "neat-polyline",
      "genealogy-elbow",
      "poster-genealogy",
      "relation-color",
      "compact-read",
      "horizontal-elbow",
      "ego-center",
      "direct-line",
    ]);
  });

  it("海报 / 精简 / 关系色参数正确", () => {
    expect(getViewScheme("poster-genealogy")).toMatchObject({
      density: Density.POSTER,
      edgeStyle: EdgeStyle.ELBOW,
    });
    expect(getViewScheme("compact-read")).toMatchObject({
      density: Density.COMPACT,
      chrome: "minimal",
    });
    expect(getViewScheme("relation-color").edgeTheme).toBe(EdgeTheme.RELATION);
  });

  it("本人中心 / 直系优先参数正确", () => {
    expect(getViewScheme("ego-center")).toMatchObject({
      layoutMode: "ego",
      requiresCurrentMember: true,
    });
    expect(getViewScheme("direct-line")).toMatchObject({
      branchMode: "direct",
      requiresCurrentMember: true,
    });
  });

  it("疏密度量：海报更大、精简更紧，内容倍率同步", () => {
    const def = getDensityMetrics(Density.DEFAULT);
    const poster = getDensityMetrics(Density.POSTER);
    const compact = getDensityMetrics(Density.COMPACT);
    expect(poster.generationGap).toBeGreaterThan(def.generationGap);
    expect(compact.generationGap).toBeLessThan(def.generationGap);
    expect(poster.edgeWidth).toBeGreaterThan(def.edgeWidth);
    expect(poster.cardW).toBeGreaterThan(def.cardW);
    expect(poster.cardH).toBeGreaterThan(def.cardH);
    expect(poster.contentScale).toBeGreaterThan(def.contentScale);
    expect(compact.contentScale).toBeLessThan(def.contentScale);
  });

  it("findSchemeIndexById 可循环定位", () => {
    expect(findSchemeIndexById("genealogy-elbow")).toBe(2);
    expect(findSchemeIndexById("missing")).toBe(-1);
  });

  it("横向横卡度量：更宽更矮", () => {
    const portrait = getOrientedCardMetrics(Density.DEFAULT);
    const landscape = getOrientedCardMetrics(Density.DEFAULT, { landscape: true });
    expect(portrait.landscape).toBe(false);
    expect(landscape.landscape).toBe(true);
    expect(landscape.cardW).toBeGreaterThan(landscape.cardH);
    expect(landscape.cardW).toBeGreaterThan(portrait.cardW);
    expect(landscape.cardH).toBeLessThan(portrait.cardH);
  });
});
