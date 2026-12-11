import { describe, it, expect } from "vitest";
import { findSpouseChildHighlight, mergeHighlight, resolveHoverHighlight } from "../../src/diagram/edges/spouseHighlight";

// 单元 A（主人 A，配偶 B、C 同组）；单元 K、L 分别是子女所在单元
const units = [
  { id: "A", cards: [{ id: "A" }, { id: "B" }, { id: "C" }] },
  { id: "K", cards: [{ id: "K" }] },
  { id: "L", cards: [{ id: "L" }] },
];

const rels = [
  { id: "r1", memberId: "B", relatedId: "K", relationType: "child" },
  { id: "r2", memberId: "A", relatedId: "L", relationType: "child" },
  { id: "r3", memberId: "C", relatedId: "L", relationType: "adopted_child" },
];

describe("findSpouseChildHighlight", () => {
  it("悬停配偶 B：只高亮 B 作为父母的子女线 A->K（B 的子女）", () => {
    const info = findSpouseChildHighlight({
      layoutUnits: units,
      relationships: rels,
      hoveredMemberId: "B",
    });
    expect([...info.edgeKeys]).toEqual(["A->K"]);
    expect(info.pathMemberIds.has("B")).toBe(true);
    expect(info.pathMemberIds.has("K")).toBe(true);
    expect(info.pathMemberIds.has("L")).toBe(false);
  });

  it("悬停另一位配偶 C：只高亮 C 的子女（收养关系也算）", () => {
    const info = findSpouseChildHighlight({
      layoutUnits: units,
      relationships: rels,
      hoveredMemberId: "C",
    });
    expect([...info.edgeKeys]).toEqual(["A->L"]);
  });

  it("子女记在主人名下、仅 attrs.otherParentId 指向配偶时，也归属该配偶", () => {
    const withOtherParent = [
      { id: "r4", memberId: "A", relatedId: "K", relationType: "child", attrs: { otherParentId: "B" } },
    ];
    const info = findSpouseChildHighlight({
      layoutUnits: units,
      relationships: withOtherParent,
      hoveredMemberId: "B",
    });
    expect([...info.edgeKeys]).toEqual(["A->K"]);
    expect(info.pathMemberIds.has("K")).toBe(true);
    // 同一个孩子被另一位配偶悬停时不应亮起
    expect(
      findSpouseChildHighlight({ layoutUnits: units, relationships: withOtherParent, hoveredMemberId: "C" }),
    ).toBeNull();
  });

  it("悬停主人 A 不做配偶高亮（返回 null，交给路径高亮）", () => {
    expect(
      findSpouseChildHighlight({ layoutUnits: units, relationships: rels, hoveredMemberId: "A" }),
    ).toBeNull();
  });

  it("配偶没有子女 / 不在任何单元中时返回 null", () => {
    const noKids = [...units];
    expect(
      findSpouseChildHighlight({
        layoutUnits: noKids,
        relationships: [],
        hoveredMemberId: "B",
      }),
    ).toBeNull();
    expect(
      findSpouseChildHighlight({ layoutUnits: units, relationships: rels, hoveredMemberId: "X" }),
    ).toBeNull();
    expect(
      findSpouseChildHighlight({ layoutUnits: units, relationships: rels, hoveredMemberId: null }),
    ).toBeNull();
  });

  it("子女与配偶同单元（无跨单元线）不计入", () => {
    const sameUnit = [{ id: "A", cards: [{ id: "A" }, { id: "B" }, { id: "K" }] }];
    const r = [{ id: "r", memberId: "B", relatedId: "K", relationType: "child" }];
    expect(
      findSpouseChildHighlight({ layoutUnits: sameUnit, relationships: r, hoveredMemberId: "B" }),
    ).toBeNull();
  });
});

describe("resolveHoverHighlight", () => {
  const pathInfo = { edgeKeys: new Set(["A->K"]), pathMemberIds: new Set(["me", "B"]), pathNames: ["我", "B"] };
  const spouseInfo = { edgeKeys: new Set(["A->L"]), pathMemberIds: new Set(["B", "L"]), pathNames: [] };

  it("没有本人基准（未选中）：路径与配偶子女高亮合并", () => {
    const m = resolveHoverHighlight({ pathInfo, spouseInfo, currentMemberId: null });
    expect([...m.edgeKeys].sort()).toEqual(["A->K", "A->L"]);
    expect([...m.pathMemberIds].sort()).toEqual(["B", "L", "me"]);
  });

  it("有本人基准（选中态）：只取路径高亮，不叠加配偶子女高亮", () => {
    expect(resolveHoverHighlight({ pathInfo, spouseInfo, currentMemberId: "me" })).toBe(pathInfo);
  });

  it("选中态但无路径（如悬停不可达的人）：返回 null，不回退到配偶高亮", () => {
    expect(resolveHoverHighlight({ pathInfo: null, spouseInfo, currentMemberId: "me" })).toBeNull();
  });

  it("未选中且只有一份时返回那一份", () => {
    expect(resolveHoverHighlight({ pathInfo, spouseInfo: null, currentMemberId: null })).toBe(pathInfo);
    expect(resolveHoverHighlight({ pathInfo: null, spouseInfo, currentMemberId: null })).toBe(spouseInfo);
  });
});

describe("mergeHighlight", () => {
  const a = { edgeKeys: new Set(["x"]), pathMemberIds: new Set(["p"]), pathNames: ["n"] };
  const b = { edgeKeys: new Set(["y"]), pathMemberIds: new Set(["q"]), pathNames: [] };

  it("任一为空时返回另一份，两者都空返回 null", () => {
    expect(mergeHighlight(null, b)).toBe(b);
    expect(mergeHighlight(a, null)).toBe(a);
    expect(mergeHighlight(null, null)).toBeNull();
  });

  it("两份都有时合并边与成员集合", () => {
    const m = mergeHighlight(a, b);
    expect([...m.edgeKeys].sort()).toEqual(["x", "y"]);
    expect([...m.pathMemberIds].sort()).toEqual(["p", "q"]);
    expect(m.pathNames).toEqual(["n"]);
  });
});
