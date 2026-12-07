import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinship/index.js";
import { getTitle, m, rel } from "./helpers.js";

// 直接同辈边（relationType = sibling，长者记在 attrs.elderId）：
// 不经共同父母记录，兄 / 弟 / 姐 / 妹由长幼与成员性别推导。

describe("kinship 直接同辈边（无共同父母记录）", () => {
  it("哥哥→弟弟：从两侧视角都能推算", () => {
    const members = [m("me", "我", "male"), m("bro", "兄", "male")];
    const rels = [rel("r1", "me", "bro", "sibling", { elderId: "bro" })];

    expect(getTitle(calcAllTitles("me", members, rels), "bro")).toBe("哥哥");
    expect(getTitle(calcAllTitles("bro", members, rels), "me")).toBe("弟弟");
  });

  it("姐姐→妹妹：从两侧视角都能推算", () => {
    const members = [m("me", "我", "female"), m("sis", "姐", "female")];
    const rels = [rel("r1", "me", "sis", "sibling", { elderId: "sis" })];

    expect(getTitle(calcAllTitles("me", members, rels), "sis")).toBe("姐姐");
    expect(getTitle(calcAllTitles("sis", members, rels), "me")).toBe("妹妹");
  });

  it("elderId 指向本人：对方是弟弟", () => {
    const members = [m("me", "我", "male"), m("bro", "弟", "male")];
    const rels = [rel("r1", "me", "bro", "sibling", { elderId: "me" })];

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
      rel("r1", "me", "bro", "sibling", { elderId: "bro" }),
      rel("r2", "bro", "nephew", "child"),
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
    const rels = [rel("r1", "me", "sis", "sibling", { elderId: "me" })];

    expect(getTitle(calcAllTitles("me", members, rels), "sis")).toBe("妹妹");
    expect(getTitle(calcAllTitles("sis", members, rels), "me")).toBe("哥哥");
  });

  it("未标注长幼时按生日推断；生日不全按弟妹处理", () => {
    const members = [m("me", "我", "male", "1990-01-01"), m("bro", "兄", "male", "1985-01-01")];
    const rels = [rel("r1", "me", "bro", "sibling")];
    expect(getTitle(calcAllTitles("me", members, rels), "bro")).toBe("哥哥");
    expect(getTitle(calcAllTitles("bro", members, rels), "me")).toBe("弟弟");

    const noDates = [m("me", "我", "male"), m("bro", "兄", "male")];
    expect(getTitle(calcAllTitles("me", noDates, rels), "bro")).toBe("弟弟");
  });
});
