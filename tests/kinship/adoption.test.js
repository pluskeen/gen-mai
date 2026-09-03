import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m, rel } from "./helpers.js";

// 所有期望值均由 relationship.js 实际运行 calcAllTitles 后确认。
const samples = [
  {
    name: "领养-养子显示为儿子",
    fromId: "me",
    toId: "s",
    expected: "儿子",
    members: [
      m("me", "我", "male", "1975-01-01"),
      m("s", "养子", "male", "2000-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "s", relationType: "adopted_son" },
    ],
  },
  {
    name: "领养-养女显示为女儿",
    fromId: "me",
    toId: "d",
    expected: "女儿",
    members: [
      m("me", "我", "female", "1975-01-01"),
      m("d", "养女", "female", "2002-01-01"),
    ],
    relationships: [
      {
        id: "r1",
        memberId: "me",
        relatedId: "d",
        relationType: "adopted_daughter",
      },
    ],
  },
];

describe("kinshipCalculatorV3 回归-领养", () => {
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

describe("kinshipCalculatorV3 养子", () => {
  it("养子展示为儿子", () => {
    const members = [
      m("me", "我", "male", "1975-01-01"),
      m("s", "养子", "male", "2000-01-01"),
    ];
    const rels = [rel("r1", "me", "s", "adopted_son")];
    expect(getTitle(calcAllTitles("me", members, rels), "s")).toBe("儿子");
  });

  it("养女展示为女儿", () => {
    const members = [
      m("me", "我", "female", "1975-01-01"),
      m("d", "养女", "female", "2002-01-01"),
    ];
    const rels = [rel("r1", "me", "d", "adopted_daughter")];
    expect(getTitle(calcAllTitles("me", members, rels), "d")).toBe("女儿");
  });
});
