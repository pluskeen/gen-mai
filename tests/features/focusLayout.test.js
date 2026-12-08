import { describe, expect, it } from "vitest";
import { buildFamilyLayout } from "../../src/diagram";
import {
  buildEgoOrientedTree,
  classifyDirectUnits,
  collectVisibleUnitIndices,
  findUnitIndexByMemberId,
  invertParentOf,
} from "../../src/diagram/layouts/focusGraph";
import { buildFamilyUnitGraph } from "../../src/diagram/layouts/familyUnits";
import { LayoutMode } from "../../src/config/layoutModes";

const M = (id, name, gender = "male") => ({ id, name, gender });
const R = (id, memberId, relatedId, relationType, attrs = {}) => ({
  id,
  memberId,
  relatedId,
  relationType,
  attrs,
});

/**
 *   GF
 *    |
 *   F ── uncle
 *  / \
 * E   sib
 * |
 * C
 */
function pedigree() {
  const members = [
    M("gf", "祖"),
    M("f", "父"),
    M("uncle", "叔"),
    M("e", "本人"),
    M("sib", "兄"),
    M("c", "子"),
    M("cousin", "堂"),
  ];
  const relationships = [
    R(1, "gf", "f", "child"),
    R(2, "gf", "uncle", "child"),
    R(3, "f", "e", "child"),
    R(4, "f", "sib", "child"),
    R(5, "e", "c", "child"),
    R(6, "uncle", "cousin", "child"),
  ];
  return { members, relationships };
}

describe("focusGraph", () => {
  it("直系 = 祖先 + 本人 + 后代；旁系不含叔伯堂表", () => {
    const { members, relationships } = pedigree();
    const { rawUnits, childrenOf } = buildFamilyUnitGraph({ members, relationships });
    const ego = findUnitIndexByMemberId(rawUnits, "e");
    const parentOf = invertParentOf(childrenOf);
    const direct = classifyDirectUnits(ego, childrenOf, parentOf);
    const ids = [...direct].map((i) => rawUnits[i].mainId).sort();
    expect(ids).toEqual(["c", "e", "f", "gf"].sort());
  });

  it("折叠时旁系不可见；展开父节点后可见叔伯支", () => {
    const { members, relationships } = pedigree();
    const { rawUnits, childrenOf } = buildFamilyUnitGraph({ members, relationships });
    const ego = findUnitIndexByMemberId(rawUnits, "e");
    const parentOf = invertParentOf(childrenOf);
    const direct = classifyDirectUnits(ego, childrenOf, parentOf);
    const collapsed = collectVisibleUnitIndices({
      rawUnits,
      childrenOf,
      directUnits: direct,
      expandedParentMainIds: new Set(),
    });
    expect([...collapsed].map((i) => rawUnits[i].mainId).sort()).toEqual(
      ["c", "e", "f", "gf"].sort(),
    );

    const gfIdx = findUnitIndexByMemberId(rawUnits, "gf");
    const expanded = collectVisibleUnitIndices({
      rawUnits,
      childrenOf,
      directUnits: direct,
      expandedParentMainIds: new Set([rawUnits[gfIdx].mainId]),
    });
    const expandedIds = [...expanded].map((i) => rawUnits[i].mainId).sort();
    expect(expandedIds).toContain("uncle");
    expect(expandedIds).toContain("cousin");
  });

  it("本人中心：祖在上、子在下，同辈同层", () => {
    const { members, relationships } = pedigree();
    const { rawUnits, childrenOf } = buildFamilyUnitGraph({ members, relationships });
    const ego = findUnitIndexByMemberId(rawUnits, "e");
    const tree = buildEgoOrientedTree({ rawUnits, childrenOf, egoIdx: ego });
    const byId = (id) => findUnitIndexByMemberId(rawUnits, id);
    expect(tree.level.get(byId("gf"))).toBeLessThan(tree.level.get(byId("f")));
    expect(tree.level.get(byId("f"))).toBeLessThan(tree.level.get(byId("e")));
    expect(tree.level.get(byId("e"))).toBe(tree.level.get(byId("sib")));
    expect(tree.level.get(byId("e"))).toBeLessThan(tree.level.get(byId("c")));
  });
});

describe("横向横卡布局", () => {
  it("横向树用横卡尺寸，配偶纵向叠高", () => {
    const members = [
      M("h", "夫"),
      M("w1", "妻一", "female"),
      M("w2", "妻二", "female"),
    ];
    const relationships = [
      R(1, "h", "w1", "spouse", { orderBy: { h: 1, w1: 1 } }),
      R(2, "h", "w2", "spouse", { orderBy: { h: 2, w2: 1 } }),
    ];
    const portrait = buildFamilyLayout({
      mode: LayoutMode.VERTICAL,
      members,
      relationships,
    })[0];
    const landscape = buildFamilyLayout({
      mode: LayoutMode.HORIZONTAL,
      members,
      relationships,
      options: { cardW: 152, cardH: 64, padX: 6, padY: 6, spouseGap: 10 },
    })[0];
    expect(portrait.w).toBeGreaterThan(portrait.h);
    expect(landscape.h).toBeGreaterThan(landscape.w);
    expect(landscape.cards).toHaveLength(3);
    // 横卡锚点：水平居中于卡片，垂直居中于整叠
    expect(landscape.coupleCX).toBeCloseTo(6 + 152 / 2);
    expect(landscape.coupleCY).toBeCloseTo(6 + (64 * 3 + 10 * 2) / 2);
  });
});

describe("buildFamilyLayout 本人中心 / 直系优先", () => {
  it("本人中心布局可用且含本人与祖先", () => {
    const { members, relationships } = pedigree();
    const units = buildFamilyLayout({
      mode: LayoutMode.EGO,
      members,
      relationships,
      currentMemberId: "e",
    });
    const ids = units.map((u) => u.id);
    expect(ids).toContain("e");
    expect(ids).toContain("gf");
    expect(ids).toContain("sib");
    const yOf = (id) => units.find((u) => u.id === id).y;
    expect(yOf("gf")).toBeLessThan(yOf("e"));
    expect(yOf("e")).toBeLessThan(yOf("c"));
  });

  it("直系优先默认隐藏叔伯；展开后出现", () => {
    const { members, relationships } = pedigree();
    const collapsed = buildFamilyLayout({
      mode: LayoutMode.VERTICAL,
      members,
      relationships,
      currentMemberId: "e",
      branchMode: "direct",
      expandedParentIds: new Set(),
    });
    expect(collapsed.map((u) => u.id).sort()).toEqual(["c", "e", "f", "gf"].sort());
    const gf = collapsed.find((u) => u.id === "gf");
    expect(gf.collateralFold?.count).toBeGreaterThan(0);
    expect(gf.collateralFold.expanded).toBe(false);

    const opened = buildFamilyLayout({
      mode: LayoutMode.VERTICAL,
      members,
      relationships,
      currentMemberId: "e",
      branchMode: "direct",
      expandedParentIds: new Set(["gf"]),
    });
    expect(opened.map((u) => u.id)).toEqual(
      expect.arrayContaining(["uncle", "cousin"]),
    );
  });

});
