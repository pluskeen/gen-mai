import { describe, expect, it } from "vitest";
import { EdgeStyle } from "../../src/config/edgeStyles";
import { LayoutMode } from "../../src/config/layoutModes";
import { RelationType } from "../../src/config/relationTypes";
import { EdgeTheme } from "../../src/config/viewSchemes";
import { buildFamilyEdges } from "../../src/diagram/edges/buildFamilyEdges";
import {
  computeBusCoord,
  routeVerticalElbow,
} from "../../src/diagram/edges/routers/elbow";

function unit(id, x, y, w, h, coupleCX) {
  return { id, x, y, w, h, coupleCX, cards: [{ id }] };
}

describe("elbow router", () => {
  it("同父多子共用 busY", () => {
    const parent = unit("p", 100, 0, 200, 120, 100);
    const c1 = unit("c1", 0, 200, 100, 120, 50);
    const c2 = unit("c2", 200, 200, 100, 120, 50);
    const busY = computeBusCoord(parent, [c1, c2], LayoutMode.VERTICAL);
    expect(busY).toBe((120 + 205) / 2);

    const d1 = routeVerticalElbow(parent, c1, busY);
    const d2 = routeVerticalElbow(parent, c2, busY);
    expect(d1).toContain(`L200,${busY - 8}`); // approx mid with corner - just check shared mid appears
    expect(d1).toContain(`Q200,${busY}`);
    expect(d2).toContain(`Q200,${busY}`);
  });

  it("有横向偏移时路径含圆角 Q", () => {
    const parent = unit("p", 0, 0, 100, 100, 50);
    const child = unit("c", 100, 160, 100, 100, 50);
    const d = routeVerticalElbow(parent, child, 130);
    expect(d).toMatch(/Q/);
    expect(d.startsWith("M50,100")).toBe(true);
  });
});

describe("buildFamilyEdges elbow + relation theme", () => {
  const layoutUnits = [
    { id: "u1", x: 100, y: 0, w: 100, h: 120, coupleCX: 50, cards: [{ id: "dad" }] },
    { id: "u2", x: 0, y: 200, w: 100, h: 120, coupleCX: 50, cards: [{ id: "son" }] },
    { id: "u3", x: 200, y: 200, w: 100, h: 120, coupleCX: 50, cards: [{ id: "adopted" }] },
  ];
  const relationships = [
    { id: "r1", memberId: "dad", relatedId: "son", relationType: RelationType.CHILD },
    {
      id: "r2",
      memberId: "dad",
      relatedId: "adopted",
      relationType: RelationType.ADOPTED_CHILD,
    },
  ];

  it("族谱肘线：同父两边路径均含总线圆角", () => {
    const edges = buildFamilyEdges({
      layoutUnits,
      relationships,
      layoutMode: LayoutMode.VERTICAL,
      edgeStyle: EdgeStyle.ELBOW,
    });
    expect(edges).toHaveLength(2);
    expect(edges.every((e) => e.d.includes("Q"))).toBe(true);
  });

  it("关系着色：血亲与收养同 path 色、同实线", () => {
    const edges = buildFamilyEdges({
      layoutUnits,
      relationships,
      layoutMode: LayoutMode.VERTICAL,
      edgeStyle: EdgeStyle.ELBOW,
      edgeTheme: EdgeTheme.RELATION,
    });
    const blood = edges.find((e) => e.key.includes("u2"));
    const adopted = edges.find((e) => e.key.includes("u3"));
    expect(blood.stroke).toContain("--gm-path");
    expect(adopted.stroke).toContain("--gm-path");
    expect(adopted.dash).toBeUndefined();
    expect(adopted.markerId).toBe(blood.markerId);
  });
});
