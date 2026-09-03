import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m } from "./helpers.js";

// 祖辈旁系（爷爷/曾祖父的兄弟）与直系长辈——目标相对基准人处于祖辈及以上世代。
// 所有期望值均由 relationship.js 实际运行 calcAllTitles 后确认。
const samples = [
  // ── 爷爷的同辈 ──────────────────────────────────────────
  {
    name: "伯公（爷爷的哥哥）",
    fromId: "me",
    toId: "ugf",
    expected: "伯公",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖", "male", "1915-01-01"),
      m("ugf", "伯爷", "male", "1937-01-01"), // 爷爷的哥哥
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
    ],
  },
  {
    name: "叔公（爷爷的弟弟）",
    fromId: "me",
    toId: "ugf",
    expected: "叔公",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖", "male", "1915-01-01"),
      m("ugf", "叔爷", "male", "1943-01-01"), // 爷爷的弟弟
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
    ],
  },
  // ── 直系祖先 ───────────────────────────────────────────
  {
    name: "曾祖父",
    fromId: "me",
    toId: "ggf",
    expected: "曾祖父",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖", "male", "1915-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
    ],
  },
  // ── 直系祖先的配偶 ────────────────────────────────────
  {
    name: "曾祖母（曾祖父的妻子）",
    fromId: "me",
    toId: "ggm",
    expected: "曾祖母",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖父", "male", "1915-01-01"),
      m("ggm", "曾祖母", "female", "1917-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ggf", relatedId: "ggm", relationType: "spouse" },
    ],
  },
  // ── 曾祖辈旁系 ─────────────────────────────────────────
  {
    name: "伯曾祖父（曾祖父的哥哥）",
    fromId: "me",
    toId: "uggf",
    expected: "伯曾祖父",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖父", "male", "1915-01-01"),
      m("gggf", "高祖父", "male", "1890-01-01"),
      m("uggf", "伯曾祖", "male", "1912-01-01"), // 曾祖父的哥哥
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ggf", relatedId: "gggf", relationType: "father" },
      { id: "r5", memberId: "uggf", relatedId: "gggf", relationType: "father" },
    ],
  },
  {
    // 叔曾祖父 = 曾祖父的弟弟（_findSiblingRefId 深度 3）
    name: "叔曾祖父（曾祖父的弟弟）",
    fromId: "me",
    toId: "uggf",
    expected: "叔曾祖父",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖父", "male", "1915-01-01"),
      m("gggf", "高祖父", "male", "1890-01-01"),
      m("uggf", "叔曾祖", "male", "1918-01-01"), // 曾祖父(1915)的弟弟
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ggf", relatedId: "gggf", relationType: "father" },
      { id: "r5", memberId: "uggf", relatedId: "gggf", relationType: "father" },
    ],
  },
  // ── 爷爷的爸爸的哥哥（伯曾祖父）的子女及配偶（d=1）────
  {
    // 爷爷的爸爸的哥哥的儿子，比爷爷年长 → 堂伯祖父
    name: "堂伯祖父（爷爷的爸爸的哥哥的儿子，比爷爷年长）",
    fromId: "me",
    toId: "son",
    expected: "堂伯祖父",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖", "male", "1915-01-01"),
      m("gggf", "高祖", "male", "1890-01-01"),
      m("uggf", "伯曾祖父", "male", "1912-01-01"), // 曾祖父的哥哥
      m("son", "目标", "male", "1937-01-01"), // 比爷爷(1940)年长 → 堂伯祖父
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ggf", relatedId: "gggf", relationType: "father" },
      { id: "r5", memberId: "uggf", relatedId: "gggf", relationType: "father" },
      { id: "r6", memberId: "son", relatedId: "uggf", relationType: "father" },
    ],
  },
  {
    // 爷爷的爸爸的哥哥的女儿 → 堂姑祖母
    name: "堂姑祖母（爷爷的爸爸的哥哥的女儿）",
    fromId: "me",
    toId: "daughter",
    expected: "堂姑祖母",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖", "male", "1915-01-01"),
      m("gggf", "高祖", "male", "1890-01-01"),
      m("uggf", "伯曾祖父", "male", "1912-01-01"),
      m("daughter", "目标", "female", "1939-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ggf", relatedId: "gggf", relationType: "father" },
      { id: "r5", memberId: "uggf", relatedId: "gggf", relationType: "father" },
      {
        id: "r6",
        memberId: "daughter",
        relatedId: "uggf",
        relationType: "father",
      },
    ],
  },
  {
    // 爷爷的爸爸的哥哥的女儿的老公 → 堂姑祖父
    name: "堂姑祖父（爷爷的爸爸的哥哥的女儿的老公）",
    fromId: "me",
    toId: "husband",
    expected: "堂姑祖父",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖", "male", "1915-01-01"),
      m("gggf", "高祖", "male", "1890-01-01"),
      m("uggf", "伯曾祖父", "male", "1912-01-01"),
      m("daughter", "堂姑祖母", "female", "1939-01-01"),
      m("husband", "目标", "male", "1937-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ggf", relatedId: "gggf", relationType: "father" },
      { id: "r5", memberId: "uggf", relatedId: "gggf", relationType: "father" },
      {
        id: "r6",
        memberId: "daughter",
        relatedId: "uggf",
        relationType: "father",
      },
      {
        id: "r7",
        memberId: "husband",
        relatedId: "daughter",
        relationType: "spouse",
      },
    ],
  },
];

describe("kinshipCalculatorV3 回归-祖辈旁系与直系长辈", () => {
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
