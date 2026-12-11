import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinship/index.js";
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
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "gf", relatedId: "f", relationType: "child" },
      { id: "r3", memberId: "gf", relatedId: "u1", relationType: "child" },
      { id: "r4", memberId: "gf", relatedId: "u2", relationType: "child" },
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
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "gf", relatedId: "f", relationType: "child" },
      { id: "r3", memberId: "gf", relatedId: "u1", relationType: "child" },
      { id: "r4", memberId: "gf", relatedId: "u2", relationType: "child" },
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
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "gf", relatedId: "f", relationType: "child" },
      { id: "r3", memberId: "gf", relatedId: "u1", relationType: "child" },
      { id: "r4", memberId: "gf", relatedId: "u2", relationType: "child" },
      { id: "r5", memberId: "gf", relatedId: "u3", relationType: "child" },
      { id: "r6", memberId: "gf", relatedId: "u4", relationType: "child" },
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
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "gf", relatedId: "f", relationType: "child" },
      { id: "r3", memberId: "gf", relatedId: "u1", relationType: "child" },
      { id: "r4", memberId: "gf", relatedId: "u2", relationType: "child" },
      { id: "r5", memberId: "gf", relatedId: "u3", relationType: "child" },
      { id: "r6", memberId: "gf", relatedId: "u4", relationType: "child" },
    ],
  },
  // ── 姻亲继承排行（配偶须带上舅/姨的 rank）────────────────────
  {
    name: "排行-大舅妈（母有两兄，长兄之妻）",
    fromId: "me",
    toId: "uw1",
    expected: "大舅妈",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("mo", "母", "female", "1970-01-01"),
      m("u1", "大舅", "male", "1963-01-01"),
      m("u2", "二舅", "male", "1967-01-01"),
      m("uw1", "大舅妈", "female", "1964-01-01"),
      m("uw2", "二舅妈", "female", "1968-01-01"),
      m("mgf", "外公", "male", "1940-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "u1", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "u2", relationType: "child" },
      { id: "r5", memberId: "u1", relatedId: "uw1", relationType: "spouse" },
      { id: "r6", memberId: "u2", relatedId: "uw2", relationType: "spouse" },
    ],
  },
  {
    name: "排行-二舅妈（母有两兄，次兄之妻）",
    fromId: "me",
    toId: "uw2",
    expected: "二舅妈",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("mo", "母", "female", "1970-01-01"),
      m("u1", "大舅", "male", "1963-01-01"),
      m("u2", "二舅", "male", "1967-01-01"),
      m("uw1", "大舅妈", "female", "1964-01-01"),
      m("uw2", "二舅妈", "female", "1968-01-01"),
      m("mgf", "外公", "male", "1940-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "u1", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "u2", relationType: "child" },
      { id: "r5", memberId: "u1", relatedId: "uw1", relationType: "spouse" },
      { id: "r6", memberId: "u2", relatedId: "uw2", relationType: "spouse" },
    ],
  },
  {
    name: "排行-二姨丈（母有两姐，次姐之夫）",
    fromId: "me",
    toId: "ah2",
    expected: "二姨丈",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("mo", "母", "female", "1970-01-01"),
      m("a1", "大姨", "female", "1963-01-01"),
      m("a2", "二姨", "female", "1967-01-01"),
      m("ah1", "大姨丈", "male", "1962-01-01"),
      m("ah2", "二姨丈", "male", "1966-01-01"),
      m("mgf", "外公", "male", "1940-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "a1", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "a2", relationType: "child" },
      { id: "r5", memberId: "a1", relatedId: "ah1", relationType: "spouse" },
      { id: "r6", memberId: "a2", relatedId: "ah2", relationType: "spouse" },
    ],
  },
];

describe("kinship 回归-排行", () => {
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
