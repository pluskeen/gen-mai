import { describe, expect, it } from "vitest";
import { RULES, validateFamilyData } from "../../src/utils/dataValidator.js";

describe("dataValidator registry", () => {
  it("暴露规则注册表", () => {
    expect(RULES.map((r) => r.id)).toEqual([
      "name",
      "relationship",
      "cycle",
      "date",
    ]);
  });

  it("空姓名报 N1", () => {
    const { errors } = validateFamilyData(
      [{ id: "a", name: "" }],
      [],
    );
    expect(errors.some((e) => e.code === "N1")).toBe(true);
  });

  it("亲子环路报 E4", () => {
    const members = [
      { id: "a", name: "甲", gender: "male" },
      { id: "b", name: "乙", gender: "male" },
    ];
    const relationships = [
      { id: "r1", memberId: "b", relatedId: "a", relationType: "child" },
      { id: "r2", memberId: "a", relatedId: "b", relationType: "child" },
    ];
    const { errors } = validateFamilyData(members, relationships);
    expect(errors.some((e) => e.code === "E4")).toBe(true);
  });
});

describe("婚姻制度相关校验", () => {
  const members = [
    { id: "h", name: "夫", gender: "male" },
    { id: "w1", name: "妻一", gender: "female", isSpouseMember: true },
    { id: "w2", name: "妻二", gender: "female", isSpouseMember: true },
    { id: "c1", name: "子", gender: "male" },
  ];
  const twoActive = [
    { id: "r1", memberId: "h", relatedId: "w1", relationType: "spouse" },
    { id: "r2", memberId: "h", relatedId: "w2", relationType: "spouse" },
  ];

  it("多段存续婚姻：仅「仅一段存续」族谱报 E1，多段并存不报", () => {
    const mono = validateFamilyData(members, twoActive, { marriagePolicy: "monogamy" });
    expect(mono.errors.some((e) => e.code === "E1" && e.memberId === "h")).toBe(true);
    const plural = validateFamilyData(members, twoActive, { marriagePolicy: "plural" });
    expect(plural.errors.some((e) => e.code === "E1")).toBe(false);
    const dflt = validateFamilyData(members, twoActive);
    expect(dflt.errors.some((e) => e.code === "E1")).toBe(false);
  });

  it("同一对成员既是亲子又是兄弟姐妹报 E6", () => {
    const rels = [
      { id: "r1", memberId: "h", relatedId: "c1", relationType: "child" },
      { id: "r2", memberId: "h", relatedId: "c1", relationType: "sibling" },
    ];
    const { errors } = validateFamilyData(members, rels);
    expect(errors.some((e) => e.code === "E6")).toBe(true);
  });

  it("伴侣与婚姻并存于同一对成员报 E6", () => {
    const rels = [
      { id: "r1", memberId: "h", relatedId: "w1", relationType: "spouse" },
      { id: "r2", memberId: "h", relatedId: "w1", relationType: "partner" },
    ];
    const { errors } = validateFamilyData(members, rels);
    expect(errors.some((e) => e.code === "E6")).toBe(true);
  });

  it("多段婚姻下子女未确认另一方报 W6；确认后不再报", () => {
    const unconfirmed = [
      ...twoActive,
      { id: "r3", memberId: "h", relatedId: "c1", relationType: "child", attrs: {} },
    ];
    expect(validateFamilyData(members, unconfirmed).warnings.some((w) => w.code === "W6")).toBe(true);

    const confirmed = [
      ...twoActive,
      { id: "r3", memberId: "h", relatedId: "c1", relationType: "child", attrs: { otherParentId: "w2" } },
    ];
    const res = validateFamilyData(members, confirmed);
    expect(res.warnings.some((w) => w.code === "W6")).toBe(false);
    expect(res.warnings.some((w) => w.code === "W5")).toBe(false);

    const unknown = [
      ...twoActive,
      { id: "r3", memberId: "h", relatedId: "c1", relationType: "child", attrs: { otherParentId: null } },
    ];
    expect(validateFamilyData(members, unknown).warnings.some((w) => w.code === "W6")).toBe(false);
  });

  it("另一方与父/母没有婚姻或伴侣记录报 W5", () => {
    const rels = [
      { id: "r1", memberId: "h", relatedId: "w1", relationType: "spouse" },
      { id: "r3", memberId: "h", relatedId: "c1", relationType: "child", attrs: { otherParentId: "w2" } },
    ];
    expect(validateFamilyData(members, rels).warnings.some((w) => w.code === "W5")).toBe(true);
  });

  it("另一方成员已被删除：W5 提示「已不存在」而非显示成员 id", () => {
    const rels = [
      { id: "r1", memberId: "h", relatedId: "w1", relationType: "spouse" },
      { id: "r3", memberId: "h", relatedId: "c1", relationType: "child", attrs: { otherParentId: "gone" } },
    ];
    const w5 = validateFamilyData(members, rels).warnings.filter((w) => w.code === "W5");
    expect(w5).toHaveLength(1);
    expect(w5[0].message).toContain("已不存在");
  });

  it("非婚伴侣可作为另一方且不触发 W5", () => {
    const rels = [
      { id: "r1", memberId: "h", relatedId: "w1", relationType: "partner" },
      { id: "r3", memberId: "h", relatedId: "c1", relationType: "child", attrs: { otherParentId: "w1" } },
    ];
    expect(validateFamilyData(members, rels).warnings.some((w) => w.code === "W5")).toBe(false);
  });
});
