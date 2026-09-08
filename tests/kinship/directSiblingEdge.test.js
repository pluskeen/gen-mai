import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m, rel } from "./helpers.js";

// 直接同辈边（ELDER_BROTHER/YOUNGER_BROTHER/ELDER_SISTER/YOUNGER_SISTER）：
// 不经共同父母记录，仅由 relationType 本身标注兄弟姐妹关系。

describe("kinshipCalculatorV3 直接同辈边（无共同父母记录）", () => {
  it("哥哥→弟弟：从两侧视角都能推算", () => {
    const members = [m("me", "我", "male"), m("bro", "兄", "male")];
    const rels = [rel("r1", "me", "bro", "elder_brother")];

    expect(getTitle(calcAllTitles("me", members, rels), "bro")).toBe("哥哥");
    expect(getTitle(calcAllTitles("bro", members, rels), "me")).toBe("弟弟");
  });

  it("姐姐→妹妹：从两侧视角都能推算", () => {
    const members = [m("me", "我", "female"), m("sis", "姐", "female")];
    const rels = [rel("r1", "me", "sis", "elder_sister")];

    expect(getTitle(calcAllTitles("me", members, rels), "sis")).toBe("姐姐");
    expect(getTitle(calcAllTitles("sis", members, rels), "me")).toBe("妹妹");
  });

  it("younger_brother：relatedId 是 memberId 的弟弟", () => {
    const members = [m("me", "我", "male"), m("bro", "弟", "male")];
    const rels = [rel("r1", "me", "bro", "younger_brother")];

    expect(getTitle(calcAllTitles("me", members, rels), "bro")).toBe("弟弟");
    expect(getTitle(calcAllTitles("bro", members, rels), "me")).toBe("哥哥");
  });

  it("哥哥的儿子（直接同辈边的后代，即侄子）", () => {
    const members = [
      m("me", "我", "male"),
      m("bro", "兄", "male"),
      m("nephew", "侄子", "male"),
    ];
    const rels = [
      rel("r1", "me", "bro", "elder_brother"),
      rel("r2", "bro", "nephew", "son"),
    ];

    expect(getTitle(calcAllTitles("me", members, rels), "nephew")).toBe(
      "侄子",
    );
  });

  it("异性兄弟姐妹（哥哥的妹妹场景，各自独立成立）", () => {
    const members = [
      m("me", "我", "male"),
      m("sis", "妹", "female"),
    ];
    const rels = [rel("r1", "me", "sis", "younger_sister")];

    expect(getTitle(calcAllTitles("me", members, rels), "sis")).toBe("妹妹");
    expect(getTitle(calcAllTitles("sis", members, rels), "me")).toBe("哥哥");
  });
});
