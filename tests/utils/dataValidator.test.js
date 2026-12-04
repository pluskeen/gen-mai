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
      { id: "r1", memberId: "a", relatedId: "b", relationType: "father" },
      { id: "r2", memberId: "b", relatedId: "a", relationType: "father" },
    ];
    const { errors } = validateFamilyData(members, relationships);
    expect(errors.some((e) => e.code === "E4")).toBe(true);
  });
});
