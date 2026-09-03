import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m } from "./helpers.js";

// 所有期望值均由 relationship.js 实际运行 calcAllTitles 后确认。
const samples = [
  // ── 父辈旁系多人排行（canRank 逻辑）─────────────────────────────
  {
    // 父有两个哥哥：大伯(1963)/二伯(1967)
    name: "排行-大伯（父有两兄，年长者为大伯）",
    fromId: "me",
    toId: "u1",
    expected: "大伯",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("u1", "大伯", "male", "1963-01-01"),
      m("u2", "二伯", "male", "1967-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "u1", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "u2", relatedId: "gf", relationType: "father" },
    ],
  },
  {
    // 同场景，u2=二伯
    name: "排行-二伯（父有两兄，次年长者为二伯）",
    fromId: "me",
    toId: "u2",
    expected: "二伯",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("u1", "大伯", "male", "1963-01-01"),
      m("u2", "二伯", "male", "1967-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "u1", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "u2", relatedId: "gf", relationType: "father" },
    ],
  },
  {
    // 父有两个哥哥(1963/1967)、两个弟弟(1973/1976)：大伯/二伯/大叔/二叔
    name: "排行-大叔（父有两兄两弟，年幼弟中最长为大叔）",
    fromId: "me",
    toId: "u3",
    expected: "大叔",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("u1", "大伯", "male", "1963-01-01"),
      m("u2", "二伯", "male", "1967-01-01"),
      m("u3", "大叔", "male", "1973-01-01"),
      m("u4", "二叔", "male", "1976-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "u1", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "u2", relatedId: "gf", relationType: "father" },
      { id: "r5", memberId: "u3", relatedId: "gf", relationType: "father" },
      { id: "r6", memberId: "u4", relatedId: "gf", relationType: "father" },
    ],
  },
  {
    // 同场景，u4=二叔
    name: "排行-二叔（父有两兄两弟，第二年幼弟为二叔）",
    fromId: "me",
    toId: "u4",
    expected: "二叔",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("u1", "大伯", "male", "1963-01-01"),
      m("u2", "二伯", "male", "1967-01-01"),
      m("u3", "大叔", "male", "1973-01-01"),
      m("u4", "二叔", "male", "1976-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "u1", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "u2", relatedId: "gf", relationType: "father" },
      { id: "r5", memberId: "u3", relatedId: "gf", relationType: "father" },
      { id: "r6", memberId: "u4", relatedId: "gf", relationType: "father" },
    ],
  },
];

describe("kinshipCalculatorV3 回归-排行", () => {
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
