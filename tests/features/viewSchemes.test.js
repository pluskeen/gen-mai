import { describe, expect, it } from "vitest";
import { EdgeStyle } from "../../src/config/edgeStyles";
import { LayoutMode } from "../../src/config/layoutModes";
import {
  Density,
  EdgeTheme,
  findSchemeByLayoutEdge,
  findSchemeIndexById,
  getDensityMetrics,
  getViewScheme,
  VIEW_SCHEMES,
} from "../../src/config/viewSchemes";

describe("viewSchemes", () => {
  it("具名方案数量与顺序稳定", () => {
    expect(VIEW_SCHEMES).toHaveLength(7);
    expect(VIEW_SCHEMES.map((s) => s.id)).toEqual([
      "classic-curve",
      "neat-polyline",
      "genealogy-elbow",
      "poster-genealogy",
      "relation-color",
      "compact-read",
      "horizontal-elbow",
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

  it("findSchemeByLayoutEdge 匹配默认疏密的经典组合", () => {
    const matched = findSchemeByLayoutEdge(LayoutMode.VERTICAL, EdgeStyle.CURVE);
    expect(matched?.id).toBe("classic-curve");
  });

  it("疏密度量：海报更大、精简更紧", () => {
    const def = getDensityMetrics(Density.DEFAULT);
    const poster = getDensityMetrics(Density.POSTER);
    const compact = getDensityMetrics(Density.COMPACT);
    expect(poster.generationGap).toBeGreaterThan(def.generationGap);
    expect(compact.generationGap).toBeLessThan(def.generationGap);
    expect(poster.edgeWidth).toBeGreaterThan(def.edgeWidth);
  });

  it("findSchemeIndexById 可循环定位", () => {
    expect(findSchemeIndexById("genealogy-elbow")).toBe(2);
    expect(findSchemeIndexById("missing")).toBe(-1);
  });
});
