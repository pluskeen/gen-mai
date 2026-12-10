import { describe, expect, it } from "vitest";
import { buildContext, calcTitle } from "../../src/utils/kinship/index.js";

describe("titleAliases in calcTitle", () => {
  it("别名覆盖标准称谓展示", () => {
    const members = [
      { id: "me", name: "我", gender: "male", birthDate: "2000-01-01" },
      { id: "f", name: "父", gender: "male", birthDate: "1970-01-01" },
    ];
    const relationships = [
      { id: 1, memberId: "f", relatedId: "me", relationType: "child" },
    ];
    const context = buildContext("me", members, relationships);
    const standard = calcTitle("me", "f", context).title;
    const aliased = calcTitle("me", "f", context, { f: "老爹" }).title;

    expect(standard).toBe("爸爸");
    expect(aliased).toBe("老爹");
  });
});