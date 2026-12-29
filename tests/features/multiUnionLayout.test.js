import { describe, expect, it } from "vitest";
import { EdgeStyle } from "../../src/config/edgeStyles";
import { LayoutMode } from "../../src/config/layoutModes";
import { buildFamilyEdges } from "../../src/diagram/edges/buildFamilyEdges";
import { buildFamilyTreeLayout } from "../../src/diagram/layouts/familyTreeLayout";

const M = (id, name, gender, extra = {}) => ({ id, name, gender, ...extra });

/** 张父：一婚王氏(离)、二婚李氏、伴侣赵姑；子女分属不同对象 */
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
    rel(1, "f", "w1", "divorced", { orderBy: { f: 1, w1: 1 } }),
    rel(2, "f", "w2", "spouse", { orderBy: { f: 2, w2: 1 } }),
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
  });

  it("角标：一婚 / 二婚，离婚加「·离」；伴侣单独标注且不占婚次", () => {
    const { units } = layout();
    const root = units.find((u) => u.id === "f");
    const badge = Object.fromEntries(root.cards.map((c) => [c.id, c.spouseBadge]));
    expect(badge.f).toBe("");
    expect(badge.w1).toBe("一婚·离");
    expect(badge.w2).toBe("二婚");
    expect(badge.p1).toBe("伴侣");
    expect(root.cards.find((c) => c.id === "p1").isPartner).toBe(true);
  });

  it("单段存续婚姻不显示角标；单段已离婚显示「一婚·离」", () => {
    const members = [M("h", "夫", "male"), M("w", "妻", "female", { isSpouseMember: true })];
    const mk = (relationType) => [
      { id: 1, memberId: "h", relatedId: "w", relationType, attrs: { orderBy: { h: 1, w: 1 } } },
    ];
    const plain = buildFamilyTreeLayout({ members, relationships: mk("spouse") })[0];
    expect(plain.cards[1].spouseBadge).toBe("");
    const divorced = buildFamilyTreeLayout({ members, relationships: mk("divorced") })[0];
    expect(divorced.cards[1].spouseBadge).toBe("一婚·离");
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

  it.each([
    [EdgeStyle.POLYLINE],
    [EdgeStyle.ELBOW],
    [EdgeStyle.CURVE],
  ])("纵向布局（%s）：同一婚姻卡组的所有亲子线共用唯一起点（整组中心）", (edgeStyle) => {
    const { units, relationships } = layout();
    const edges = buildFamilyEdges({
      layoutUnits: units,
      relationships,
      layoutMode: LayoutMode.VERTICAL,
      edgeStyle,
    });
    const root = units.find((u) => u.id === "f");
    expect(edges).toHaveLength(4);
    const starts = new Set(edges.map((e) => e.d.match(/^M([\d.-]+),([\d.-]+)/).slice(1, 3).join(",")));
    expect(starts.size).toBe(1);
    const [sx, sy] = [...starts][0].split(",").map(Number);
    expect(sx).toBeCloseTo(root.x + root.coupleCX);
    expect(sy).toBeCloseTo(root.y + root.h);
  });

  it("横向布局：同样只有唯一起点", () => {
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
    rel(3, "h1", "w", "spouse", { orderBy: { h1: 1, w: 1 } }),
    rel(4, "h2", "w", "spouse", { orderBy: { h2: 1, w: 2 } }),
    rel(5, "h1", "k1", "child", { otherParentId: "w" }),
    rel(6, "h2", "k2", "child", { otherParentId: "w" }),
  ];
  const units = buildFamilyTreeLayout({ members, relationships, currentMemberId: null, direction: "vertical" });
  const unit = (id) => units.find((u) => u.id === id);

  it("妻子在两位丈夫的单元里各画一张同等卡片，并标记出现次数", () => {
    expect(units.flatMap((u) => u.cards.map((c) => c.id)).filter((id) => id === "w")).toHaveLength(2);
    expect(unit("h1").cards.map((c) => c.id)).toEqual(["h1", "w"]);
    expect(unit("h2").cards.map((c) => c.id)).toEqual(["h2", "w"]);
    expect(unit("h1").cards.find((c) => c.id === "w").appearCount).toBe(2);
    expect(unit("h2").cards.find((c) => c.id === "w").appearCount).toBe(2);
    expect(unit("h1").cards.find((c) => c.id === "h1").appearCount).toBe(1);
  });

  it("母亲已出现在父亲单元时，子女卡不再重复贴父母芯片", () => {
    expect(unit("k2").parentChips.map((c) => c.name)).toEqual([]);
    expect(unit("k1").parentChips).toEqual([]);
  });

  it("第二位丈夫单元的宽度计入共享配偶卡片", () => {
    expect(unit("h2").cards).toHaveLength(2);
    expect(unit("h2").w).toBe(unit("h1").w);
  });
});
