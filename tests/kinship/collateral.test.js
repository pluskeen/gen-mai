import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m, rel } from "./helpers.js";

// 所有期望值均由 relationship.js 实际运行 calcAllTitles 后确认。
const samples = [
  // ── 父辈旁系（需要爷爷节点）────────────────────────────────────
  {
    // 伯父：父之兄。相对序位 rank=1（兄中最年长）→ pathText='爸爸的大哥'
    // relationship.js('爸爸的大哥', 1) → ['大伯']
    name: "父辈旁系-伯父（父之兄，有生日）",
    fromId: "me",
    toId: "uncle",
    expected: "大伯",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("uncle", "伯", "male", "1967-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
    ],
  },
  {
    // 叔父：父之弟。相对序位 rank=1（弟中最年长，紧接父亲）→ pathText='爸爸的大弟'
    // relationship.js('爸爸的大弟', 1) → ['大叔']
    name: "父辈旁系-叔父（父之弟，有生日）",
    fromId: "me",
    toId: "uncle",
    expected: "大叔",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("uncle", "叔", "male", "1974-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
    ],
  },
  {
    // 姑妈：父之姐。相对父亲年长 → pathText='爸爸的姐姐' → '大姑'
    name: "父辈旁系-大姑（父之姐，有生日）",
    fromId: "me",
    toId: "aunt",
    expected: "大姑",
    members: [
      m("me", "我", "female", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("aunt", "姑", "female", "1968-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "aunt", relatedId: "gf", relationType: "father" },
    ],
  },
  {
    // 小姑：父之妹。相对父亲年幼且同辈仅一人 → pathText='爸爸的妹妹' → '小姑'
    name: "父辈旁系-小姑（父之妹，有生日）",
    fromId: "me",
    toId: "aunt",
    expected: "小姑",
    members: [
      m("me", "我", "female", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("aunt", "姑", "female", "1973-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "aunt", relatedId: "gf", relationType: "father" },
    ],
  },
  {
    // 无生日：两候选，来自 relationship.js('爸爸的哥哥') / relationship.js('爸爸的弟弟')
    name: "父辈旁系-伯父或叔父（无生日，两候选）",
    fromId: "me",
    toId: "uncle",
    expected: "伯父 / 叔叔",
    members: [
      m("me", "我", "male", null),
      m("f", "父", "male", null),
      m("uncle", "伯叔", "male", null),
      m("gf", "爷", "male", "1945-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
    ],
  },

  // ── 堂亲（me → father → grandpa ← uncle → cousin）──────────────
  {
    name: "堂亲-堂哥（目标年长，有生日）",
    fromId: "me",
    toId: "cou",
    expected: "堂哥",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("uncle", "伯", "male", "1968-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("cou", "堂兄", "male", "1993-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
    ],
  },
  {
    name: "堂亲-堂弟（目标年幼，有生日）",
    fromId: "me",
    toId: "cou",
    expected: "堂弟",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("uncle", "叔", "male", "1968-01-01"),
      m("gf", "爷", "male", "1944-01-01"),
      m("cou", "堂弟", "male", "1995-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
    ],
  },
  {
    name: "堂亲-堂姐（目标年长，有生日）",
    fromId: "me",
    toId: "cou",
    expected: "堂姐",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("uncle", "伯", "male", "1968-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("cou", "堂姐", "female", "1993-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
    ],
  },
  {
    name: "堂亲-堂妹（目标年幼，有生日）",
    fromId: "me",
    toId: "cou",
    expected: "堂妹",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("uncle", "叔", "male", "1968-01-01"),
      m("gf", "爷", "male", "1944-01-01"),
      m("cou", "堂妹", "female", "1995-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
    ],
  },
  {
    name: "堂亲-堂哥或堂弟（无生日，两候选）",
    fromId: "me",
    toId: "cou",
    expected: "堂哥 / 堂弟",
    members: [
      m("me", "我", "male", null),
      m("f", "父", "male", null),
      m("uncle", "伯叔", "male", null),
      m("gf", "爷", "male", "1945-01-01"),
      m("cou", "堂兄弟", "male", null),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
    ],
  },

  {
    // 侄子：弟之子。用 sibLabel='哥哥' 生成 pathText='哥哥的儿子'
    // relationship.js('哥哥的儿子', 1) → ['侄子']
    name: "侄甥-侄子（弟之子）",
    fromId: "me",
    toId: "nephew",
    expected: "侄子",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("bro", "弟", "male", "1993-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("nephew", "侄", "male", "2020-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "bro", relatedId: "f", relationType: "father" },
      {
        id: "r3",
        memberId: "nephew",
        relatedId: "bro",
        relationType: "father",
      },
    ],
  },
  {
    // 侄女：弟之女。pathText='哥哥的女儿'
    // relationship.js('哥哥的女儿', 1) → ['侄女']
    name: "侄甥-侄女（弟之女）",
    fromId: "me",
    toId: "niece",
    expected: "侄女",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("bro", "弟", "male", "1993-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("niece", "侄女", "female", "2020-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "bro", relatedId: "f", relationType: "father" },
      { id: "r3", memberId: "niece", relatedId: "bro", relationType: "father" },
    ],
  },
  {
    // 外甥：妹之子。sibLabel='姐姐' → pathText='姐姐的儿子'
    // relationship.js('姐姐的儿子', 1) → ['外甥']
    name: "侄甥-外甥（妹之子）",
    fromId: "me",
    toId: "nephew",
    expected: "外甥",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("sis", "妹", "female", "1993-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("nephew", "外甥", "male", "2020-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "sis", relatedId: "f", relationType: "father" },
      {
        id: "r3",
        memberId: "nephew",
        relatedId: "sis",
        relationType: "mother",
      },
    ],
  },
  {
    // 外甥女：妹之女。pathText='姐姐的女儿'
    // relationship.js('姐姐的女儿', 1) → ['外甥女']
    name: "侄甥-外甥女（妹之女）",
    fromId: "me",
    toId: "niece",
    expected: "外甥女",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("sis", "妹", "female", "1993-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("niece", "外甥女", "female", "2020-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "sis", relatedId: "f", relationType: "father" },
      { id: "r3", memberId: "niece", relatedId: "sis", relationType: "mother" },
    ],
  },
  {
    // 侄孙：弟之孙（弟弟的儿子的儿子）
    name: "侄甥-侄孙（弟弟的儿子的儿子）",
    fromId: "me",
    toId: "grandnephew",
    expected: "侄孙",
    members: [
      m("me", "我", "male", "1988-01-01"),
      m("bro", "弟", "male", "1992-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("nephew", "侄", "male", "2015-01-01"),
      m("grandnephew", "侄孙", "male", "2040-01-01"),
    ],
    relationships: [
      rel("r1", "me", "f", "father"),
      rel("r2", "bro", "f", "father"),
      rel("r3", "bro", "nephew", "son"),
      rel("r4", "nephew", "grandnephew", "son"),
    ],
  },
];

describe("kinshipCalculatorV3 回归-旁系", () => {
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

// 堂亲/姑表亲及其后代、配偶——爷爷的哥哥（伯公）与曾祖父的哥哥（伯曾祖父）的子孙旁系
const cousinSamples = [
  // ── 爷爷的哥哥（伯公）的子女及配偶（d=0）──────────────
  {
    // 爷爷的哥哥的儿子，比父亲年幼 → 堂叔
    name: "堂叔（爷爷的哥哥的儿子，比父亲年幼）",
    fromId: "me",
    toId: "son",
    expected: "堂叔",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖", "male", "1915-01-01"),
      m("ugf", "伯公", "male", "1937-01-01"), // 爷爷的哥哥
      m("son", "目标", "male", "1967-01-01"), // 比父亲(1965)年幼 → 堂叔
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
      { id: "r5", memberId: "son", relatedId: "ugf", relationType: "father" },
    ],
  },
  {
    // 爷爷的哥哥的女儿 → 堂姑
    name: "堂姑（爷爷的哥哥的女儿）",
    fromId: "me",
    toId: "daughter",
    expected: "堂姑",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖", "male", "1915-01-01"),
      m("ugf", "伯公", "male", "1937-01-01"),
      m("daughter", "目标", "female", "1965-06-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
      {
        id: "r5",
        memberId: "daughter",
        relatedId: "ugf",
        relationType: "father",
      },
    ],
  },
  {
    // 爷爷的哥哥的女儿的老公 → 堂姑丈
    name: "堂姑丈（爷爷的哥哥的女儿的老公）",
    fromId: "me",
    toId: "husband",
    expected: "堂姑丈",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("ggf", "曾祖", "male", "1915-01-01"),
      m("ugf", "伯公", "male", "1937-01-01"),
      m("daughter", "堂姑", "female", "1966-01-01"),
      m("husband", "目标", "male", "1963-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
      {
        id: "r5",
        memberId: "daughter",
        relatedId: "ugf",
        relationType: "father",
      },
      {
        id: "r6",
        memberId: "husband",
        relatedId: "daughter",
        relationType: "spouse",
      },
    ],
  },
  // ── 姑表亲（爸爸的姐妹的子女）─────────────────────────────
  {
    name: "姑表哥（爸爸的姐姐的儿子，比我年长）",
    fromId: "me",
    toId: "cou",
    expected: "姑表哥",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("aunt", "姑", "female", "1967-01-01"), // 爸爸的姐姐
      m("cou", "表哥", "male", "1993-01-01"), // 比我年长
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "aunt", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "aunt", relationType: "mother" },
    ],
  },
  {
    name: "姑表妹（爸爸的姐姐的女儿，比我年轻）",
    fromId: "me",
    toId: "cou",
    expected: "姑表妹",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("gf", "爷", "male", "1942-01-01"),
      m("aunt", "姑", "female", "1968-01-01"),
      m("cou", "表妹", "female", "1995-01-01"), // 比我年轻
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "aunt", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "aunt", relationType: "mother" },
    ],
  },

  // ── 堂亲/姑表亲的后代 ──────────────────────────────────────
  {
    // 堂哥（伯父之子）的儿子 → 堂侄
    name: "堂侄（堂哥之子）",
    fromId: "me",
    toId: "target",
    expected: "堂侄",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("uncle", "伯", "male", "1963-01-01"),
      m("cou", "堂哥", "male", "1988-01-01"),
      m("target", "目标", "male", "2010-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
      {
        id: "r5",
        memberId: "target",
        relatedId: "cou",
        relationType: "father",
      },
    ],
  },
  {
    // 堂哥的女儿 → 堂侄女
    name: "堂侄女（堂哥之女）",
    fromId: "me",
    toId: "target",
    expected: "堂侄女",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("uncle", "伯", "male", "1963-01-01"),
      m("cou", "堂哥", "male", "1988-01-01"),
      m("target", "目标", "female", "2010-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
      {
        id: "r5",
        memberId: "target",
        relatedId: "cou",
        relationType: "father",
      },
    ],
  },
  {
    // 堂姐（伯父之女）的儿子 → 堂外甥
    name: "堂外甥（堂姐之子）",
    fromId: "me",
    toId: "target",
    expected: "堂外甥",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("uncle", "伯", "male", "1963-01-01"),
      m("cou", "堂姐", "female", "1988-01-01"),
      m("target", "目标", "male", "2010-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
      {
        id: "r5",
        memberId: "target",
        relatedId: "cou",
        relationType: "mother",
      },
    ],
  },
  {
    // 堂姐的女儿 → 堂外甥女
    name: "堂外甥女（堂姐之女）",
    fromId: "me",
    toId: "target",
    expected: "堂外甥女",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("gf", "爷", "male", "1940-01-01"),
      m("uncle", "伯", "male", "1963-01-01"),
      m("cou", "堂姐", "female", "1988-01-01"),
      m("target", "目标", "female", "2010-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
      {
        id: "r5",
        memberId: "target",
        relatedId: "cou",
        relationType: "mother",
      },
    ],
  },

  // ── 堂亲的配偶（年龄收窄）─────────────────────────────────
  {
    // 堂哥（比我年长）的老婆 → 堂嫂
    name: "堂嫂（堂哥的老婆，有生日收窄）",
    fromId: "me",
    toId: "sp",
    expected: "堂嫂",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("uncle", "伯", "male", "1968-01-01"),
      m("cou", "堂哥", "male", "1993-01-01"), // 比我年长 → 堂嫂
      m("sp", "堂嫂", "female", "1994-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
      { id: "r5", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },
  {
    // 堂弟（比我年幼）的老婆 → 堂弟媳
    name: "堂弟媳（堂弟的老婆，有生日收窄）",
    fromId: "me",
    toId: "sp",
    expected: "堂弟媳",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("gf", "爷", "male", "1944-01-01"),
      m("uncle", "叔", "male", "1968-01-01"),
      m("cou", "堂弟", "male", "1995-01-01"), // 比我年幼 → 堂弟媳
      m("sp", "堂弟媳", "female", "1996-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
      { id: "r5", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },
  {
    // 堂姐（比我年长）的老公 → 堂姐夫
    name: "堂姐夫（堂姐的老公，有生日收窄）",
    fromId: "me",
    toId: "sp",
    expected: "堂姐夫",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("uncle", "伯", "male", "1968-01-01"),
      m("cou", "堂姐", "female", "1993-01-01"), // 比我年长 → 堂姐夫
      m("sp", "堂姐夫", "male", "1991-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
      { id: "r5", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },
  {
    // 堂妹（比我年幼）的老公 → 堂妹夫
    name: "堂妹夫（堂妹的老公，有生日收窄）",
    fromId: "me",
    toId: "sp",
    expected: "堂妹夫",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("gf", "爷", "male", "1944-01-01"),
      m("uncle", "叔", "male", "1968-01-01"),
      m("cou", "堂妹", "female", "1995-01-01"), // 比我年幼 → 堂妹夫
      m("sp", "堂妹夫", "male", "1993-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
      { id: "r5", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },
  {
    // 堂弟的老婆，无生日 → 保留两候选
    name: "堂嫂或堂弟媳（无生日，两候选）",
    fromId: "me",
    toId: "sp",
    expected: "堂嫂 / 堂弟媳",
    members: [
      m("me", "我", "male", null),
      m("f", "父", "male", null),
      m("gf", "爷", "male", "1945-01-01"),
      m("uncle", "伯叔", "male", null),
      m("cou", "堂亲", "male", null),
      m("sp", "配偶", "female", null),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "uncle", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "uncle", relationType: "father" },
      { id: "r5", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },

  // ── 姑表亲的配偶（年龄收窄）───────────────────────────────
  {
    // 姑表哥（比我年长）的老婆 → 姑表嫂
    name: "姑表嫂（姑表哥的老婆，有生日收窄）",
    fromId: "me",
    toId: "sp",
    expected: "姑表嫂",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("aunt", "姑", "female", "1967-01-01"),
      m("cou", "姑表哥", "male", "1993-01-01"), // 比我年长 → 姑表嫂
      m("sp", "姑表嫂", "female", "1994-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "aunt", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "aunt", relationType: "mother" },
      { id: "r5", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },
  {
    // 姑表弟（比我年幼）的老婆 → 姑表弟媳
    name: "姑表弟媳（姑表弟的老婆，有生日收窄）",
    fromId: "me",
    toId: "sp",
    expected: "姑表弟媳",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("gf", "爷", "male", "1942-01-01"),
      m("aunt", "姑", "female", "1968-01-01"),
      m("cou", "姑表弟", "male", "1995-01-01"), // 比我年幼 → 姑表弟媳
      m("sp", "姑表弟媳", "female", "1996-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "aunt", relatedId: "gf", relationType: "father" },
      { id: "r4", memberId: "cou", relatedId: "aunt", relationType: "mother" },
      { id: "r5", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },

  // ── 堂姑表亲及其配偶（爷爷的兄弟的女儿的子女）──────────
  {
    // 爷爷的哥哥的女儿的儿子，比我年长 → 堂姑表哥
    name: "堂姑表亲-堂姑表哥（爷爷兄弟的女儿之子，比我年长）",
    fromId: "me",
    toId: "cou",
    expected: "堂姑表哥",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("ggf", "曾祖", "male", "1920-01-01"),
      m("ugf", "伯公", "male", "1942-01-01"), // 爷爷的哥哥
      m("aunt", "堂姑", "female", "1967-01-01"), // 伯公的女儿
      m("cou", "堂姑表哥", "male", "1993-01-01"), // 比我年长
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
      { id: "r5", memberId: "aunt", relatedId: "ugf", relationType: "father" },
      { id: "r6", memberId: "cou", relatedId: "aunt", relationType: "mother" },
    ],
  },
  {
    // 爷爷的弟弟的女儿的女儿，比我年幼 → 堂姑表妹
    name: "堂姑表亲-堂姑表妹（爷爷兄弟的女儿之女，比我年幼）",
    fromId: "me",
    toId: "cou",
    expected: "堂姑表妹",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("gf", "爷", "male", "1942-01-01"),
      m("ggf", "曾祖", "male", "1918-01-01"),
      m("ugf", "叔公", "male", "1944-01-01"), // 爷爷的弟弟
      m("aunt", "堂姑", "female", "1968-01-01"),
      m("cou", "堂姑表妹", "female", "1995-01-01"), // 比我年幼
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
      { id: "r5", memberId: "aunt", relatedId: "ugf", relationType: "father" },
      { id: "r6", memberId: "cou", relatedId: "aunt", relationType: "mother" },
    ],
  },
  {
    // 堂姑表哥（比我年长）的老婆 → 堂姑表嫂
    name: "堂姑表亲-堂姑表嫂（堂姑表哥的老婆，有生日收窄）",
    fromId: "me",
    toId: "sp",
    expected: "堂姑表嫂",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("ggf", "曾祖", "male", "1920-01-01"),
      m("ugf", "伯公", "male", "1942-01-01"),
      m("aunt", "堂姑", "female", "1967-01-01"),
      m("cou", "堂姑表哥", "male", "1993-01-01"), // 比我年长 → 堂姑表嫂
      m("sp", "堂姑表嫂", "female", "1994-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
      { id: "r5", memberId: "aunt", relatedId: "ugf", relationType: "father" },
      { id: "r6", memberId: "cou", relatedId: "aunt", relationType: "mother" },
      { id: "r7", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },
  {
    // 堂姑表弟（比我年幼）的老婆 → 堂姑表弟媳
    name: "堂姑表亲-堂姑表弟媳（堂姑表弟的老婆，有生日收窄）",
    fromId: "me",
    toId: "sp",
    expected: "堂姑表弟媳",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("gf", "爷", "male", "1942-01-01"),
      m("ggf", "曾祖", "male", "1918-01-01"),
      m("ugf", "叔公", "male", "1944-01-01"),
      m("aunt", "堂姑", "female", "1968-01-01"),
      m("cou", "堂姑表弟", "male", "1995-01-01"), // 比我年幼 → 堂姑表弟媳
      m("sp", "堂姑表弟媳", "female", "1996-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
      { id: "r5", memberId: "aunt", relatedId: "ugf", relationType: "father" },
      { id: "r6", memberId: "cou", relatedId: "aunt", relationType: "mother" },
      { id: "r7", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },
  {
    // 堂姑表姐（比我年长）的老公 → 堂姑表姐夫
    name: "堂姑表亲-堂姑表姐夫（堂姑表姐的老公，有生日收窄）",
    fromId: "me",
    toId: "sp",
    expected: "堂姑表姐夫",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("ggf", "曾祖", "male", "1920-01-01"),
      m("ugf", "伯公", "male", "1942-01-01"),
      m("aunt", "堂姑", "female", "1967-01-01"),
      m("cou", "堂姑表姐", "female", "1993-01-01"), // 比我年长 → 堂姑表姐夫
      m("sp", "堂姑表姐夫", "male", "1991-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
      { id: "r3", memberId: "gf", relatedId: "ggf", relationType: "father" },
      { id: "r4", memberId: "ugf", relatedId: "ggf", relationType: "father" },
      { id: "r5", memberId: "aunt", relatedId: "ugf", relationType: "father" },
      { id: "r6", memberId: "cou", relatedId: "aunt", relationType: "mother" },
      { id: "r7", memberId: "cou", relatedId: "sp", relationType: "spouse" },
    ],
  },

  // ── 前姻亲：堂亲/姑表亲的离婚配偶 ────────────────────────
  {
    // 堂弟已离婚，其前妻 → 前堂弟媳（不能是前堂嫂）
    name: "前姻亲-前堂弟媳（堂弟的前妻，有生日收窄）",
    fromId: "me",
    toId: "xsp",
    expected: "前堂弟媳",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("gf", "爷", "male", "1944-01-01"),
      m("uncle", "叔", "male", "1968-01-01"),
      m("cou", "堂弟", "male", "1995-01-01"), // 比我年幼 → 前堂弟媳
      m("xsp", "前堂弟媳", "female", "1996-01-01"),
    ],
    relationships: [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gf", "father"),
      rel("r3", "uncle", "gf", "father"),
      rel("r4", "cou", "uncle", "father"),
      rel("r5", "cou", "xsp", "divorced"),
    ],
  },
  {
    // 堂哥已离婚，其前妻 → 前堂嫂
    name: "前姻亲-前堂嫂（堂哥的前妻，有生日收窄）",
    fromId: "me",
    toId: "xsp",
    expected: "前堂嫂",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("uncle", "伯", "male", "1968-01-01"),
      m("cou", "堂哥", "male", "1993-01-01"), // 比我年长 → 前堂嫂
      m("xsp", "前堂嫂", "female", "1994-01-01"),
    ],
    relationships: [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gf", "father"),
      rel("r3", "uncle", "gf", "father"),
      rel("r4", "cou", "uncle", "father"),
      rel("r5", "cou", "xsp", "divorced"),
    ],
  },
  {
    // 姑表哥已离婚，其前妻 → 前姑表嫂
    name: "前姻亲-前姑表嫂（姑表哥的前妻，有生日收窄）",
    fromId: "me",
    toId: "xsp",
    expected: "前姑表嫂",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("aunt", "姑", "female", "1967-01-01"),
      m("cou", "姑表哥", "male", "1993-01-01"), // 比我年长 → 前姑表嫂
      m("xsp", "前姑表嫂", "female", "1994-01-01"),
    ],
    relationships: [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gf", "father"),
      rel("r3", "aunt", "gf", "father"),
      rel("r4", "cou", "aunt", "mother"),
      rel("r5", "cou", "xsp", "divorced"),
    ],
  },
];

describe("kinshipCalculatorV3 回归-堂亲与姑表亲", () => {
  for (const c of cousinSamples) {
    it(c.name, () => {
      const result = getTitle(
        calcAllTitles(c.fromId, c.members, c.relationships),
        c.toId,
      );
      expect(result).toBe(c.expected);
    });
  }
});

describe("kinshipCalculatorV3 堂亲", () => {
  it("堂哥（目标年长）", () => {
    const members = [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("u", "伯", "male", "1968-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("cou", "堂兄", "male", "1993-01-01"),
    ];
    const rels = [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gf", "father"),
      rel("r3", "u", "gf", "father"),
      rel("r4", "cou", "u", "father"),
    ];
    expect(getTitle(calcAllTitles("me", members, rels), "cou")).toBe("堂哥");
  });

  it("堂弟（目标年幼）", () => {
    const members = [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1966-01-01"),
      m("u", "叔", "male", "1968-01-01"),
      m("gf", "爷", "male", "1944-01-01"),
      m("cou", "堂弟", "male", "1995-01-01"),
    ];
    const rels = [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gf", "father"),
      rel("r3", "u", "gf", "father"),
      rel("r4", "cou", "u", "father"),
    ];
    expect(getTitle(calcAllTitles("me", members, rels), "cou")).toBe("堂弟");
  });
});
