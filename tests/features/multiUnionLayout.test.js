import { describe, expect, it } from "vitest";
import { EdgeStyle } from "../../src/config/edgeStyles";
import { LayoutMode } from "../../src/config/layoutModes";
import { buildFamilyEdges } from "../../src/diagram/edges/buildFamilyEdges";
import { buildFamilyTreeLayout } from "../../src/diagram/layouts/familyTreeLayout";

const M = (id, name, gender, extra = {}) => ({ id, name, gender, ...extra });

/** 张父：正室王氏(离)、继室李氏、伴侣赵姑；子女分属不同对象 */
function scenario() {
  const members = [
    M("f", "张父", "male"),
    M("w1", "王氏", "female", { isSpouseMember: true }),
    M("w2", "李氏", "female", { isSpouseMember: true }),
    M("p1", "赵姑", "female", { isSpouseMember: true }),
    M("c3", "丙", "male"),
    M("c1", "甲", "male"),
    M("c2", "乙", "male"),
    M("c4", "丁", "male"),
  ];
  const rel = (id, memberId, relatedId, relationType, attrs = {}) => ({ id, memberId, relatedId, relationType, attrs });
  const relationships = [
    rel(1, "f", "w1", "divorced", { kind: "principal", orderBy: { f: 1, w1: 1 } }),
    rel(2, "f", "w2", "spouse", { kind: "successor", orderBy: { f: 2, w2: 1 } }),
    rel(3, "f", "p1", "partner", { orderBy: { f: 3, p1: 1 } }),
    // 故意打乱顺序：丙(赵姑) 在前，甲(王氏)、乙(李氏) 在后，丁另一方不详
    rel(4, "f", "c3", "child", { otherParentId: "p1" }),
    rel(5, "f", "c1", "child", { otherParentId: "w1" }),
    rel(6, "f", "c2", "child", { otherParentId: "w2" }),
    rel(7, "f", "c4", "child", { otherParentId: null }),
  ];
  return { members, relationships };
}

function layout(direction = "vertical") {
  const { members, relationships } = scenario();
  return {
    units: buildFamilyTreeLayout({ members, relationships, currentMemberId: null, direction }),
    relationships,
  };
}

describe("多段婚姻 / 伴侣布局", () => {
  it("非婚伴侣并入同一家庭单元，按婚序排在卡片末尾", () => {
    const { units } = layout();
    const root = units.find((u) => u.id === "f");
    expect(root.cards.map((c) => c.id)).toEqual(["f", "w1", "w2", "p1"]);
    expect(units.some((u) => u.id === "p1")).toBe(false);
    expect(root.cardCenters).toHaveLength(4);
  });

  it("角标：名分·婚次·离；伴侣单独标注且不占婚次", () => {
    const { units } = layout();
    const root = units.find((u) => u.id === "f");
    const badge = Object.fromEntries(root.cards.map((c) => [c.id, c.spouseBadge]));
    expect(badge.f).toBe("");
    expect(badge.w1).toBe("正室·1婚·离");
    expect(badge.w2).toBe("继室·2婚");
    expect(badge.p1).toBe("伴侣");
    expect(root.cards.find((c) => c.id === "p1").isPartner).toBe(true);
  });

  it("单段默认名分不显示角标；单段非默认名分显示名分", () => {
    const members = [M("h", "夫", "male"), M("w", "妻", "female", { isSpouseMember: true })];
    const mk = (kind) => [
      { id: 1, memberId: "h", relatedId: "w", relationType: "spouse", attrs: { kind, orderBy: { h: 1, w: 1 } } },
    ];
    const plain = buildFamilyTreeLayout({ members, relationships: mk("principal") })[0];
    expect(plain.cards[1].spouseBadge).toBe("");
    const concubine = buildFamilyTreeLayout({ members, relationships: mk("concubine") })[0];
    expect(concubine.cards[1].spouseBadge).toBe("侧室");
  });

  it("子女按所属夫妻分组排序：王氏 → 李氏 → 赵姑 → 不详", () => {
    const { units } = layout();
    const kids = units.filter((u) => u.id !== "f").sort((a, b) => a.x - b.x).map((u) => u.id);
    expect(kids).toEqual(["c1", "c2", "c3", "c4"]);
  });

  it("子女卡上标注外来的另一方（含伴侣）；不详不标", () => {
    const { units } = layout();
    const chips = (id) => units.find((u) => u.id === id).parentChips.map((c) => c.name);
    expect(chips("c1")).toEqual(["王氏"]);
    expect(chips("c2")).toEqual(["李氏"]);
    expect(chips("c3")).toEqual(["赵姑"]);
    expect(chips("c4")).toEqual([]);
  });

  it("纵向布局：亲子线从对应夫妻中点出线；不详则从本人卡中心出线", () => {
    const { units, relationships } = layout();
    const edges = buildFamilyEdges({
      layoutUnits: units,
      relationships,
      layoutMode: LayoutMode.VERTICAL,
      edgeStyle: EdgeStyle.POLYLINE,
    });
    const root = units.find((u) => u.id === "f");
    const startX = (childId) => {
      const e = edges.find((x) => x.key === `f->${childId}`);
      return Number(e.d.match(/^M([\d.-]+),/)[1]);
    };
    const [c0, c1, c2, c3] = root.cardCenters;
    expect(startX("c1")).toBeCloseTo(root.x + (c0 + c1) / 2); // 张父 + 王氏
    expect(startX("c2")).toBeCloseTo(root.x + (c0 + c2) / 2); // 张父 + 李氏
    expect(startX("c3")).toBeCloseTo(root.x + (c0 + c3) / 2); // 张父 + 赵姑
    expect(startX("c4")).toBeCloseTo(root.x + c0); // 另一方不详
  });

  it("横向布局：沿用整组锚点，不受按夫妻出线影响", () => {
    const { units, relationships } = layout("horizontal");
    const edges = buildFamilyEdges({
      layoutUnits: units,
      relationships,
      layoutMode: LayoutMode.HORIZONTAL,
      edgeStyle: EdgeStyle.POLYLINE,
    });
    const ys = new Set(edges.map((e) => e.d.match(/^M[\d.-]+,([\d.-]+)/)[1]));
    expect(ys.size).toBe(1);
  });

  it("旧数据（无 attrs）布局与出线保持原样", () => {
    const members = [
      M("h", "夫", "male"),
      M("w", "妻", "female", { isSpouseMember: true }),
      M("c", "子", "male"),
    ];
    const relationships = [
      { id: 1, memberId: "h", relatedId: "w", relationType: "spouse" },
      { id: 2, memberId: "h", relatedId: "c", relationType: "child" },
    ];
    const units = buildFamilyTreeLayout({ members, relationships });
    const root = units.find((u) => u.id === "h");
    expect(root.cards.map((c) => c.id)).toEqual(["h", "w"]);
    const edges = buildFamilyEdges({ layoutUnits: units, relationships, layoutMode: LayoutMode.VERTICAL, edgeStyle: EdgeStyle.POLYLINE });
    const x = Number(edges[0].d.match(/^M([\d.-]+),/)[1]);
    expect(x).toBeCloseTo(root.x + root.coupleCX);
  });
});

describe("一妻多夫布局", () => {
  const members = [
    M("ff", "公公", "male"),
    M("h1", "夫甲", "male"),
    M("h2", "夫乙", "male"),
    M("w", "妻", "female", { isSpouseMember: true }),
    M("k1", "甲子", "male"),
    M("k2", "乙子", "male"),
  ];
  const rel = (id, memberId, relatedId, relationType, attrs = {}) => ({ id, memberId, relatedId, relationType, attrs });
  const relationships = [
    rel(1, "ff", "h1", "child", { otherParentId: null }),
    rel(2, "ff", "h2", "child", { otherParentId: null }),
    rel(3, "h1", "w", "spouse", { kind: "principal", orderBy: { h1: 1, w: 1 } }),
    rel(4, "h2", "w", "spouse", { kind: "successor", orderBy: { h2: 1, w: 2 } }),
    rel(5, "h1", "k1", "child", { otherParentId: "w" }),
    rel(6, "h2", "k2", "child", { otherParentId: "w" }),
  ];
  const units = buildFamilyTreeLayout({ members, relationships, currentMemberId: null, direction: "vertical" });
  const unit = (id) => units.find((u) => u.id === id);

  it("妻子只画一张卡片，另一位丈夫的单元用芯片提示配偶", () => {
    expect(units.flatMap((u) => u.cards.map((c) => c.id)).filter((id) => id === "w")).toHaveLength(1);
    expect(unit("h1").sharedSpouses).toEqual([]);
    expect(unit("h2").sharedSpouses.map((s) => [s.name, s.label])).toEqual([["妻", "配偶"]]);
  });

  it("子女卡标出母亲：妻子不在该父亲单元时必须标，同单元单段婚姻不标", () => {
    expect(unit("k2").parentChips.map((c) => c.name)).toEqual(["妻"]);
    expect(unit("k1").parentChips).toEqual([]);
  });
});
