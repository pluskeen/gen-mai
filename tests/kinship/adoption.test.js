import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinship/index.js";
import { getTitle, m, rel } from "./helpers.js";

// 领养为独立称谓（养子/养女），不再归一成亲生儿/女。
const samples = [
  {
    name: "领养-养子显示为养子",
    fromId: "me",
    toId: "s",
    expected: "养子",
    members: [
      m("me", "我", "male", "1975-01-01"),
      m("s", "养子", "male", "2000-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "s", relationType: "adopted_child" },
    ],
  },
  {
    name: "领养-养女显示为养女",
    fromId: "me",
    toId: "d",
    expected: "养女",
    members: [
      m("me", "我", "female", "1975-01-01"),
      m("d", "养女", "female", "2002-01-01"),
    ],
    relationships: [
      {
        id: "r1",
        memberId: "me",
        relatedId: "d",
        relationType: "adopted_child",
      },
    ],
  },
];

describe("kinship 回归-领养", () => {
  for (const c of samples) {
    it(c.name, () => {
      const result = getTitle(
        calcAllTitles(c.fromId, c.members, c.relationships),
        c.toId,
      );
      expect(result).toBe(c.expected);
    });
  }
});

describe("kinship 养子", () => {
  it("养子展示为养子", () => {
    const members = [
      m("me", "我", "male", "1975-01-01"),
      m("s", "养子", "male", "2000-01-01"),
    ];
    const rels = [rel("r1", "me", "s", "adopted_child")];
    expect(getTitle(calcAllTitles("me", members, rels), "s")).toBe("养子");
  });

  it("养女展示为养女", () => {
    const members = [
      m("me", "我", "female", "1975-01-01"),
      m("d", "养女", "female", "2002-01-01"),
    ];
    const rels = [rel("r1", "me", "d", "adopted_child")];
    expect(getTitle(calcAllTitles("me", members, rels), "d")).toBe("养女");
  });
});
