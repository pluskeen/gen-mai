import { describe, expect, it } from "vitest";
import { buildFamilyLayout } from "../../src/diagram";
import {
  collectVisibleUnitIndices,
  reconcileExpandedParentIds,
} from "../../src/diagram/layouts/branchFold";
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

describe("branchFold", () => {
  it("标准折叠：收起父节点隐藏全部子女", () => {
    const { members, relationships } = pedigree();
    const { rawUnits, childrenOf, roots } = buildFamilyUnitGraph({
      members,
      relationships,
    });
    const gf = rawUnits.find((u) => u.mainId === "gf");
    const allExpanded = new Set(rawUnits.map((u) => u.mainId));
    const full = collectVisibleUnitIndices({
      rawUnits,
      childrenOf,
      roots,
      expandedParentMainIds: allExpanded,
    });
    expect([...full].map((i) => rawUnits[i].mainId)).toContain("cousin");

    const gfCollapsed = new Set(allExpanded);
    gfCollapsed.delete(gf.mainId);
    const collapsed = collectVisibleUnitIndices({
      rawUnits,
      childrenOf,
      roots,
      expandedParentMainIds: gfCollapsed,
    });
    expect([...collapsed].map((i) => rawUnits[i].mainId)).toEqual(["gf"]);
  });

  it("reconcile：null 保持跟随默认；新父节点并入展开；保留用户收起", () => {
    expect(reconcileExpandedParentIds(null, new Set(), new Set(["a", "b"]))).toBeNull();

    const prevFold = new Set(["gf", "f", "e"]);
    const prevExpanded = new Set(["gf", "e"]); // 用户收起了 f
    const nextFold = new Set(["gf", "f", "e", "newbie"]);
    const next = reconcileExpandedParentIds(prevExpanded, prevFold, nextFold);
    expect([...next].sort()).toEqual(["e", "gf", "newbie"].sort());
    expect(next.has("f")).toBe(false);
  });

  it("reconcile：已删除的父节点从展开集移除", () => {
    const next = reconcileExpandedParentIds(
      new Set(["gf", "gone"]),
      new Set(["gf", "gone"]),
      new Set(["gf"]),
    );
    expect([...next]).toEqual(["gf"]);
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
    expect(landscape.coupleCX).toBeCloseTo(6 + 152 / 2);
    expect(landscape.coupleCY).toBeCloseTo(6 + (64 * 3 + 10 * 2) / 2);
  });
});

describe("buildFamilyLayout 树折叠", () => {
  it("默认全展开；收起祖后只剩祖", () => {
    const { members, relationships } = pedigree();
    const full = buildFamilyLayout({
      mode: LayoutMode.VERTICAL,
      members,
      relationships,
      expandedParentIds: null,
    });
    expect(full.map((u) => u.id)).toEqual(
      expect.arrayContaining(["uncle", "cousin", "sib"]),
    );
    expect(full.find((u) => u.id === "gf")?.branchFold?.expanded).toBe(true);

    const collapsed = buildFamilyLayout({
      mode: LayoutMode.VERTICAL,
      members,
      relationships,
      expandedParentIds: new Set(),
    });
    expect(collapsed.map((u) => u.id)).toEqual(["gf"]);
  });
});
