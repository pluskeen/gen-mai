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
    expect(VIEW_SCHEMES).toHaveLength(8);
    expect(VIEW_SCHEMES.map((s) => s.id)).toEqual([
      "classic-curve",
      "neat-polyline",
      "genealogy-elbow",
      "relation-color",
      "seal-roster",
      "airy-scroll",
      "danqing-card",
      "horizontal-elbow",
    ]);
  });

  it("印章 / 留白 / 丹青 / 关系色参数正确", () => {
    expect(getViewScheme("seal-roster")).toMatchObject({
      cardStyle: "seal",
      edgeStyle: EdgeStyle.ELBOW,
    });
    expect(getViewScheme("airy-scroll")).toMatchObject({
      density: Density.AIRY,
      edgeStyle: EdgeStyle.ELBOW,
      cardStyle: "portrait",
    });
    expect(getViewScheme("danqing-card")).toMatchObject({
      cardStyle: "danqing",
      edgeStyle: EdgeStyle.CURVE,
    });
    expect(getViewScheme("relation-color").edgeTheme).toBe(EdgeTheme.RELATION);
  });

  it("已移除的方案回退到默认", () => {
    expect(getViewScheme("ego-center").id).toBe("classic-curve");
    expect(getViewScheme("direct-line").id).toBe("classic-curve");
    expect(getViewScheme("compact-read").id).toBe("classic-curve");
    expect(getViewScheme("poster-genealogy").id).toBe("classic-curve");
    expect(getViewScheme("modern-soft").id).toBe("classic-curve");
  });

  it("疏密度量：海报更大、留白更疏、精简更紧，内容倍率同步", () => {
    const def = getDensityMetrics(Density.DEFAULT);
    const poster = getDensityMetrics(Density.POSTER);
    const compact = getDensityMetrics(Density.COMPACT);
    const airy = getDensityMetrics(Density.AIRY);
    expect(poster.generationGap).toBeGreaterThan(def.generationGap);
    expect(compact.generationGap).toBeLessThan(def.generationGap);
    expect(airy.generationGap).toBeGreaterThan(def.generationGap);
    expect(airy.generationGap).toBeLessThan(poster.generationGap);
    expect(airy.siblingGap).toBeGreaterThan(def.siblingGap);
    expect(poster.edgeWidth).toBeGreaterThan(def.edgeWidth);
    expect(poster.cardW).toBeGreaterThan(def.cardW);
    expect(poster.cardH).toBeGreaterThan(def.cardH);
    expect(poster.contentScale).toBeGreaterThan(def.contentScale);
    expect(airy.contentScale).toBeGreaterThan(def.contentScale);
    expect(airy.contentScale).toBeLessThan(poster.contentScale);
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
