import { describe, expect, it } from "vitest";
import { RelationType } from "../../src/config/relationTypes.js";
import { groupChildrenByUnion, planOtherParentAssignment } from "../../src/domain/familyGroups.js";

const M = (id, name, gender = "male") => ({ id, name, gender });
const R = (id, memberId, relatedId, relationType, attrs) =>
  attrs === undefined ? { id, memberId, relatedId, relationType } : { id, memberId, relatedId, relationType, attrs };

const members = [
  M("f", "张父"),
  M("w1", "王氏", "female"),
  M("w2", "李氏", "female"),
  M("c1", "甲"),
  M("c2", "乙"),
  M("c3", "丙"),
  M("c4", "丁"),
  M("c5", "戊"),
];
const memberMap = new Map(members.map((m) => [m.id, m]));
const unions = [{ spouseId: "w1" }, { spouseId: "w2" }];

describe("groupChildrenByUnion", () => {
  it("按另一方归入对应的婚姻 / 伴侣", () => {
    const relationships = [
      R(1, "f", "c1", RelationType.CHILD, { otherParentId: "w1" }),
      R(2, "f", "c2", RelationType.CHILD, { otherParentId: "w2" }),
      R(3, "f", "c3", RelationType.CHILD, { otherParentId: "w1" }),
    ];
    const g = groupChildrenByUnion("f", relationships, memberMap, unions);
    expect(g.byUnion.get("w1").map((c) => c.id)).toEqual(["c1", "c3"]);
    expect(g.byUnion.get("w2").map((c) => c.id)).toEqual(["c2"]);
    expect(g.unknown).toEqual([]);
    expect(g.unconfirmed).toEqual([]);
  });

  it("otherParentId 为 null 归入「另一方不详」", () => {
    const relationships = [R(1, "f", "c4", RelationType.CHILD, { otherParentId: null })];
    const g = groupChildrenByUnion("f", relationships, memberMap, unions);
    expect(g.unknown.map((c) => c.id)).toEqual(["c4"]);
  });

  it("没有 otherParentId 字段归入「归属未确认」", () => {
    const relationships = [R(1, "f", "c5", RelationType.CHILD)];
    const g = groupChildrenByUnion("f", relationships, memberMap, unions);
    expect(g.unconfirmed.map((c) => c.id)).toEqual(["c5"]);
  });

  it("另一方不在婚姻记录里的子女按未确认处理", () => {
    const relationships = [R(1, "f", "c1", RelationType.CHILD, { otherParentId: "gone" })];
    const g = groupChildrenByUnion("f", relationships, memberMap, unions);
    expect(g.unconfirmed.map((c) => c.id)).toEqual(["c1"]);
  });

  it("只看锚点为父/母的亲子边；养子标记正确；同一子女只出现一次", () => {
    const relationships = [
      R(1, "f", "c1", RelationType.ADOPTED_CHILD, { otherParentId: "w1" }),
      R(2, "f", "c1", RelationType.CHILD, { otherParentId: "w1" }),
      R(3, "w1", "c2", RelationType.CHILD, { otherParentId: "f" }),
      R(4, "f", "w2", RelationType.SPOUSE),
    ];
    const g = groupChildrenByUnion("f", relationships, memberMap, unions);
    expect(g.byUnion.get("w1")).toEqual([
      { id: "c1", name: "甲", gender: "male", relationId: 1, isAdopted: true },
    ]);
    expect(g.byUnion.get("w2")).toEqual([]);
    expect(g.unconfirmed).toEqual([]);
  });
});

describe("planOtherParentAssignment（归属未确认 → 设置另一方）", () => {
  const child = { id: "c5", name: "戊", gender: "male", relationId: 9, isAdopted: false };
  const ext = (id) => ({ id, name: id, gender: "female", isSpouseMember: true });
  const fam = (id) => ({ id, name: id, gender: "female" });

  it("选「不详」：只写锚点的亲子边，otherParentId 为 null", () => {
    const ops = planOtherParentAssignment({
      anchorId: "f", child, otherParentId: null, relationships: [], memberMap: new Map(),
    });
    expect(ops).toEqual([{ op: "update", relId: 9, attrs: { otherParentId: null } }]);
  });

  it("另一方是外来配偶：只写锚点的亲子边，不写镜像边", () => {
    const memberMap = new Map([["w1", ext("w1")]]);
    const ops = planOtherParentAssignment({
      anchorId: "f", child, otherParentId: "w1", relationships: [], memberMap,
    });
    expect(ops).toEqual([{ op: "update", relId: 9, attrs: { otherParentId: "w1" } }]);
  });

  it("另一方是族内成员且没有镜像边：补写镜像边（养子则镜像也是养子）", () => {
    const memberMap = new Map([["mo", fam("mo")]]);
    const ops = planOtherParentAssignment({
      anchorId: "f", child: { ...child, isAdopted: true }, otherParentId: "mo", relationships: [], memberMap,
    });
    expect(ops).toEqual([
      { op: "update", relId: 9, attrs: { otherParentId: "mo" } },
      { op: "add", memberId: "mo", relatedId: "c5", relationType: RelationType.ADOPTED_CHILD, attrs: { otherParentId: "f" } },
    ]);
  });

  it("镜像边已存在但未标另一方：补上锚点", () => {
    const memberMap = new Map([["mo", fam("mo")]]);
    const relationships = [{ id: 20, memberId: "mo", relatedId: "c5", relationType: RelationType.CHILD }];
    const ops = planOtherParentAssignment({ anchorId: "f", child, otherParentId: "mo", relationships, memberMap });
    expect(ops).toEqual([
      { op: "update", relId: 9, attrs: { otherParentId: "mo" } },
      { op: "update", relId: 20, attrs: { otherParentId: "f" } },
    ]);
  });

  it("镜像边已标了别的另一方：不改动，避免一个孩子记到两段婚姻下", () => {
    const memberMap = new Map([["mo", fam("mo")]]);
    const relationships = [
      { id: 20, memberId: "mo", relatedId: "c5", relationType: RelationType.CHILD, attrs: { otherParentId: "other" } },
    ];
    const ops = planOtherParentAssignment({ anchorId: "f", child, otherParentId: "mo", relationships, memberMap });
    expect(ops).toEqual([{ op: "update", relId: 9, attrs: { otherParentId: "mo" } }]);
  });
});
