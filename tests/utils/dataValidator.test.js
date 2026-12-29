import { describe, expect, it } from "vitest";
import { RULES, validateFamilyData } from "../../src/utils/validators/index.js";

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

  it("同一条重复关系只报一次 E0（不按关系条数放大错误数）", () => {
    const members = [
      { id: "a", name: "甲", gender: "male" },
      { id: "b", name: "乙", gender: "female" },
    ];
    // 同一对父子关系存了 3 条
    const relationships = [
      { id: "r1", memberId: "a", relatedId: "b", relationType: "child" },
      { id: "r2", memberId: "a", relatedId: "b", relationType: "child" },
      { id: "r3", memberId: "a", relatedId: "b", relationType: "child" },
    ];
    const { errors } = validateFamilyData(members, relationships);
    const e0 = errors.filter((e) => e.code === "E0");
    expect(e0).toHaveLength(1);
    expect(e0[0].message).toContain("乙");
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

describe("单宗族模型校验（W8–W10，只报 warning）", () => {
  const members = [
    { id: "h", name: "族人", gender: "male" },
    { id: "w", name: "外来配偶", gender: "female", isSpouseMember: true },
    { id: "w2", name: "另一位配偶", gender: "female", isSpouseMember: true },
    { id: "c", name: "子女", gender: "male" },
  ];

  it("外来配偶直接持有亲子边或兄弟姐妹边报 W8，不报 error", () => {
    const rels = [{ id: "r1", memberId: "w", relatedId: "c", relationType: "child" }];
    const res = validateFamilyData(members, rels);
    expect(res.warnings.some((x) => x.code === "W8" && x.relationId === "r1")).toBe(true);
    expect(res.errors).toHaveLength(0);
  });

  it("结合边两端都是本谱族人报 W9", () => {
    const rels = [{ id: "r1", memberId: "h", relatedId: "h2", relationType: "spouse" }];
    const clanMembers = [...members, { id: "h2", name: "另一位族人", gender: "female" }];
    const res = validateFamilyData(clanMembers, rels);
    expect(res.warnings.some((x) => x.code === "W9" && x.relationId === "r1")).toBe(true);
  });

  it("外来配偶参与多段结合报 W10", () => {
    const rels = [
      { id: "r1", memberId: "h", relatedId: "w", relationType: "spouse" },
      { id: "r2", memberId: "h", relatedId: "w", relationType: "partner" },
    ];
    const res = validateFamilyData(members, rels);
    expect(res.warnings.some((x) => x.code === "W10" && x.memberId === "w")).toBe(true);
  });

  it("正常单宗族结构不报 W8–W10", () => {
    const rels = [
      { id: "r1", memberId: "h", relatedId: "w", relationType: "spouse" },
      { id: "r2", memberId: "h", relatedId: "c", relationType: "child", attrs: { otherParentId: "w" } },
    ];
    const res = validateFamilyData(members, rels);
    expect(res.warnings.some((x) => ["W8", "W9", "W10"].includes(x.code))).toBe(false);
  });
});

describe("离婚日期校验（W7）", () => {
  const members = [
    { id: "h", name: "夫", gender: "male", birthDate: "1950-01-01" },
    { id: "w", name: "妻", gender: "female", birthDate: "1955-01-01", deathDate: "2000-01-01", isSpouseMember: true },
  ];
  const rel = (divorceDate) => [
    { id: "u", memberId: "h", relatedId: "w", relationType: "divorced", attrs: { divorceDate } },
  ];
  const w7 = (r) => validateFamilyData(members, r).warnings.filter((w) => w.code === "W7");

  it("合理或留空不报", () => {
    expect(w7(rel("1985-06-06"))).toHaveLength(0);
    expect(w7(rel(undefined))).toHaveLength(0);
  });

  it("早于出生、晚于去世、晚于今天都报 W7，并带上关系定位信息", () => {
    expect(w7(rel("1952-01-01"))[0].message).toContain("出生日期");
    expect(w7(rel("2001-01-01"))[0].message).toContain("去世日期");
    const future = w7(rel("2999-01-01"));
    expect(future).toHaveLength(1);
    expect(future[0].relationId).toBe("u");
  });

  it("存续婚姻即使带离婚日期字段也不校验", () => {
    const r = [{ id: "u", memberId: "h", relatedId: "w", relationType: "spouse", attrs: { divorceDate: "1900-01-01" } }];
    expect(w7(r)).toHaveLength(0);
  });
});
