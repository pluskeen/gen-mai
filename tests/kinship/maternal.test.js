import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinship/index.js";
import { getTitle, m } from "./helpers.js";

// 所有期望值均由 relationship.js 实际运行 calcAllTitles 后确认。
const samples = [
  {
    name: "外公（妈妈的爸爸）",
    fromId: "me",
    toId: "mgf",
    expected: "外公",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
    ],
  },
  {
    name: "外婆（妈妈的妈妈）",
    fromId: "me",
    toId: "mgm",
    expected: "外婆",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgm", "外婆", "female", "1950-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgm", relatedId: "mo", relationType: "child" },
    ],
  },

  {
    name: "大舅（妈妈的哥哥）",
    fromId: "me",
    toId: "uncle",
    expected: "大舅",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1974-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("uncle", "舅", "male", "1970-01-01"), // 妈妈的哥哥
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "uncle", relationType: "child" },
    ],
  },
  {
    name: "小舅（妈妈的弟弟）",
    fromId: "me",
    toId: "uncle",
    expected: "小舅",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("uncle", "舅", "male", "1976-01-01"), // 妈妈的弟弟
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "uncle", relationType: "child" },
    ],
  },
  {
    name: "大姨（妈妈的姐姐）",
    fromId: "me",
    toId: "aunt",
    expected: "大姨",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1974-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("aunt", "姨", "female", "1970-01-01"), // 妈妈的姐姐
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "aunt", relationType: "child" },
    ],
  },
  {
    // 母亲在场时不可把母亲算进姐妹排行；唯一年幼姨妈 → '妈妈的大妹' → '大姨'
    // （与唯一年幼舅舅排成「大叔」同理；若路径用「妹妹」则是「小姨」）
    name: "大姨（妈妈的唯一妹妹，母亲在场）",
    fromId: "me",
    toId: "aunt",
    expected: "大姨",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("aunt", "姨", "female", "1976-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "aunt", relationType: "child" },
    ],
  },
  {
    // 两名年幼姨妈：年幼子集内排行 → 大妹/二妹 → 大姨/二姨（母亲本人不得挤占序号）
    name: "二姨（妈妈的第二妹妹，母亲在场）",
    fromId: "me",
    toId: "aunt2",
    expected: "二姨",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1970-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("aunt1", "大姨", "female", "1972-01-01"),
      m("aunt2", "二姨", "female", "1975-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "aunt1", relationType: "child" },
      { id: "r5", memberId: "mgf", relatedId: "aunt2", relationType: "child" },
    ],
  },
  {
    name: "大舅妈（妈妈的哥哥的老婆）",
    fromId: "me",
    toId: "auntlaw",
    expected: "大舅妈",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1974-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("uncle", "舅", "male", "1970-01-01"),
      m("auntlaw", "舅妈", "female", "1971-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "uncle", relationType: "child" },
      {
        id: "r5",
        memberId: "uncle",
        relatedId: "auntlaw",
        relationType: "spouse",
      },
    ],
  },

  {
    name: "舅表哥（妈妈的哥哥的儿子，比我年长）",
    fromId: "me",
    toId: "cou",
    expected: "舅表哥",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1974-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("uncle", "舅", "male", "1970-01-01"),
      m("cou", "表哥", "male", "1993-01-01"), // 比我(1995)年长
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "uncle", relationType: "child" },
      { id: "r5", memberId: "uncle", relatedId: "cou", relationType: "child" },
    ],
  },
  {
    name: "舅表妹（妈妈的哥哥的女儿，比我年轻）",
    fromId: "me",
    toId: "cou",
    expected: "舅表妹",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("mo", "母", "female", "1968-01-01"),
      m("mgf", "外公", "male", "1943-01-01"),
      m("uncle", "舅", "male", "1966-01-01"),
      m("cou", "表妹", "female", "1995-01-01"), // 比我(1990)年轻
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "uncle", relationType: "child" },
      { id: "r5", memberId: "uncle", relatedId: "cou", relationType: "child" },
    ],
  },
  {
    name: "姨哥（妈妈的姐姐的儿子，比我年长）",
    fromId: "me",
    toId: "cou",
    expected: "姨哥",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1974-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("aunt", "姨", "female", "1970-01-01"), // 妈妈的姐姐
      m("cou", "表哥", "male", "1993-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "aunt", relationType: "child" },
      { id: "r5", memberId: "aunt", relatedId: "cou", relationType: "child" },
    ],
  },

  {
    name: "外曾祖父（妈妈的爸爸的爸爸）",
    fromId: "me",
    toId: "mggf",
    expected: "外曾祖父",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("mggf", "外曾祖", "male", "1922-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
    ],
  },
  {
    name: "外曾祖母（妈妈的爸爸的爸爸的老婆）",
    fromId: "me",
    toId: "mggm",
    expected: "外曾祖母",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1948-01-01"),
      m("mggf", "外曾祖父", "male", "1922-01-01"),
      m("mggm", "外曾祖母", "female", "1924-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
      { id: "r5", memberId: "mggf", relatedId: "mggm", relationType: "spouse" },
    ],
  },

  {
    // 舅舅的儿子（表哥）的儿子 → 舅表侄男
    name: "舅表侄（表哥之子）",
    fromId: "me",
    toId: "target",
    expected: "舅表侄男",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("mo", "母", "female", "1968-01-01"),
      m("mgf", "外公", "male", "1943-01-01"),
      m("uncle", "舅", "male", "1966-01-01"),
      m("cou", "表哥", "male", "1988-01-01"),
      m("target", "目标", "male", "2010-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "uncle", relationType: "child" },
      { id: "r5", memberId: "uncle", relatedId: "cou", relationType: "child" },
      {
        id: "r6",
        memberId: "cou",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },
  {
    // 舅舅的儿子（表哥）的女儿 → 舅表侄女
    name: "舅表侄女（表哥之女）",
    fromId: "me",
    toId: "target",
    expected: "舅表侄女",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("mo", "母", "female", "1968-01-01"),
      m("mgf", "外公", "male", "1943-01-01"),
      m("uncle", "舅", "male", "1966-01-01"),
      m("cou", "表哥", "male", "1988-01-01"),
      m("target", "目标", "female", "2010-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "uncle", relationType: "child" },
      { id: "r5", memberId: "uncle", relatedId: "cou", relationType: "child" },
      {
        id: "r6",
        memberId: "cou",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },
  {
    // 姨姨的女儿（姨表姐）的儿子 → 姨甥男
    name: "姨甥（姨表姐之子）",
    fromId: "me",
    toId: "target",
    expected: "姨甥男",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("mo", "母", "female", "1968-01-01"),
      m("mgf", "外公", "male", "1943-01-01"),
      m("aunt", "姨", "female", "1966-01-01"),
      m("cou", "姨表姐", "female", "1988-01-01"),
      m("target", "目标", "male", "2010-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgf", relatedId: "aunt", relationType: "child" },
      { id: "r5", memberId: "aunt", relatedId: "cou", relationType: "child" },
      {
        id: "r6",
        memberId: "cou",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },

  {
    name: "叔外公（外公的弟弟）",
    fromId: "me",
    toId: "target",
    expected: "叔外公",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1944-01-01"),
      m("mggf", "外曾祖", "male", "1920-01-01"),
      m("target", "叔外公", "male", "1948-01-01"), // 比外公(1944)年轻 → 弟
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
      {
        id: "r5",
        memberId: "mggf",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },
  {
    name: "伯外公（外公的哥哥）",
    fromId: "me",
    toId: "target",
    expected: "伯外公",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1944-01-01"),
      m("mggf", "外曾祖", "male", "1920-01-01"),
      m("target", "伯外公", "male", "1940-01-01"), // 比外公(1944)年长 → 哥
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
      {
        id: "r5",
        memberId: "mggf",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },

  {
    name: "堂舅（外公弟弟的儿子）",
    fromId: "me",
    toId: "target",
    expected: "堂舅",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1944-01-01"),
      m("mggf", "外曾祖", "male", "1920-01-01"),
      m("msib", "叔外公", "male", "1948-01-01"), // 外公的弟弟
      m("target", "堂舅", "male", "1970-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
      { id: "r5", memberId: "mggf", relatedId: "msib", relationType: "child" },
      {
        id: "r6",
        memberId: "msib",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },
  {
    name: "堂姨（外公弟弟的女儿）",
    fromId: "me",
    toId: "target",
    expected: "堂姨",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1944-01-01"),
      m("mggf", "外曾祖", "male", "1920-01-01"),
      m("msib", "叔外公", "male", "1948-01-01"), // 外公的弟弟
      m("target", "堂姨", "female", "1972-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
      { id: "r5", memberId: "mggf", relatedId: "msib", relationType: "child" },
      {
        id: "r6",
        memberId: "msib",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },
  {
    // 路径需要 妈妈的爸爸的弟弟的儿子的儿子的儿子（三个下行）才会得到 堂舅表侄男（sex=0 验证）
    name: "堂舅表侄男（外公弟弟的儿子的孙子，女性基准人）",
    fromId: "me",
    toId: "target",
    expected: "堂舅表侄男",
    members: [
      m("me", "我", "female", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("mo", "母", "female", "1968-01-01"),
      m("mgf", "外公", "male", "1944-01-01"),
      m("mggf", "外曾祖", "male", "1920-01-01"),
      m("msib", "叔外公", "male", "1948-01-01"), // 外公的弟弟
      m("cou", "堂舅", "male", "1970-01-01"),
      m("peer", "表哥", "male", "1988-01-01"), // 堂舅的儿子（与我同辈）
      m("target", "目标", "male", "2010-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
      { id: "r5", memberId: "mggf", relatedId: "msib", relationType: "child" },
      { id: "r6", memberId: "msib", relatedId: "cou", relationType: "child" },
      { id: "r7", memberId: "cou", relatedId: "peer", relationType: "child" },
      {
        id: "r8",
        memberId: "peer",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },

  {
    name: "舅外公（妈妈的妈妈的哥哥）",
    fromId: "me",
    toId: "target",
    expected: "舅外公",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgm", "外婆", "female", "1950-01-01"),
      m("mgmf", "mgmf", "male", "1925-01-01"), // 外婆的父亲
      m("target", "舅外公", "male", "1946-01-01"), // 比外婆(1950)年长 → 哥
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgm", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgmf", relatedId: "mgm", relationType: "child" },
      {
        id: "r5",
        memberId: "mgmf",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },

  // 外婆的姐妹（姨外婆）
  {
    name: "姨外婆（妈妈的妈妈的姐姐）",
    fromId: "me",
    toId: "target",
    expected: "姨外婆",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgm", "外婆", "female", "1950-01-01"),
      m("mgmf", "mgmf", "male", "1925-01-01"),
      m("target", "姨外婆", "female", "1947-01-01"), // 比外婆(1950)年长 → 姐
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgm", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgmf", relatedId: "mgm", relationType: "child" },
      {
        id: "r5",
        memberId: "mgmf",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },

  // 外婆兄弟的配偶（舅外婆）
  {
    name: "N-MGM-2b 舅外婆（妈妈的妈妈的哥哥的老婆）",
    fromId: "me",
    toId: "target",
    expected: "舅外婆",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgm", "外婆", "female", "1950-01-01"),
      m("mgmf", "mgmf", "male", "1925-01-01"),
      m("uncle", "uncle", "male", "1946-01-01"),
      m("target", "舅外婆", "female", "1948-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgm", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgmf", relatedId: "mgm", relationType: "child" },
      {
        id: "r5",
        memberId: "mgmf",
        relatedId: "uncle",
        relationType: "child",
      },
      {
        id: "r6",
        memberId: "uncle",
        relatedId: "target",
        relationType: "spouse",
      },
    ],
  },

  // 外婆兄弟的儿子（舅表舅父）
  {
    name: "N-MGM-3a 舅表舅父（妈妈的妈妈的哥哥的儿子）",
    fromId: "me",
    toId: "target",
    expected: "舅表舅父",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgm", "外婆", "female", "1950-01-01"),
      m("mgmf", "mgmf", "male", "1925-01-01"),
      m("uncle", "uncle", "male", "1946-01-01"),
      m("target", "target", "male", "1972-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgm", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgmf", relatedId: "mgm", relationType: "child" },
      {
        id: "r5",
        memberId: "mgmf",
        relatedId: "uncle",
        relationType: "child",
      },
      {
        id: "r6",
        memberId: "uncle",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },

  // 外婆兄弟的女儿（舅表姨母）
  {
    name: "N-MGM-3a 舅表姨母（妈妈的妈妈的哥哥的女儿）",
    fromId: "me",
    toId: "target",
    expected: "舅表姨母",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgm", "外婆", "female", "1950-01-01"),
      m("mgmf", "mgmf", "male", "1925-01-01"),
      m("uncle", "uncle", "male", "1946-01-01"),
      m("target", "target", "female", "1972-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgm", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgmf", relatedId: "mgm", relationType: "child" },
      {
        id: "r5",
        memberId: "mgmf",
        relatedId: "uncle",
        relationType: "child",
      },
      {
        id: "r6",
        memberId: "uncle",
        relatedId: "target",
        relationType: "child",
      },
    ],
  },

  // 外婆父系深层（外曾外祖父）
  {
    name: "N-MGM-4a 外曾外祖父（妈妈的妈妈的爸爸）",
    fromId: "me",
    toId: "mgmf",
    expected: "外曾外祖父",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgm", "外婆", "female", "1950-01-01"),
      m("mgmf", "外曾外祖父", "male", "1925-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgm", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgmf", relatedId: "mgm", relationType: "child" },
    ],
  },

  // 外曾外祖母（外婆父亲的老婆）
  {
    name: "N-MGM-4b 外曾外祖母（妈妈的妈妈的爸爸的老婆）",
    fromId: "me",
    toId: "mgmm",
    expected: "外曾外祖母",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgm", "外婆", "female", "1950-01-01"),
      m("mgmf", "外曾外祖父", "male", "1925-01-01"),
      m("mgmm", "外曾外祖母", "female", "1927-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgm", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mgmf", relatedId: "mgm", relationType: "child" },
      { id: "r5", memberId: "mgmf", relatedId: "mgmm", relationType: "spouse" },
    ],
  },

  {
    // 外公的哥哥的儿子的老婆 → 堂舅妈（单一结果，无需收窄）
    name: "N-6b 堂舅妈（外公兄弟之子的老婆）",
    fromId: "me",
    toId: "target",
    expected: "堂舅妈",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("mo", "母", "female", "1972-01-01"),
      m("mgf", "外公", "male", "1944-01-01"),
      m("mggf", "外曾祖", "male", "1920-01-01"),
      m("msib", "伯外公", "male", "1940-01-01"), // 外公的哥哥
      m("cou", "堂舅", "male", "1968-01-01"),
      m("target", "堂舅妈", "female", "1970-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
      { id: "r5", memberId: "mggf", relatedId: "msib", relationType: "child" },
      { id: "r6", memberId: "msib", relatedId: "cou", relationType: "child" },
      {
        id: "r7",
        memberId: "cou",
        relatedId: "target",
        relationType: "spouse",
      },
    ],
  },

  // ── 后代配偶：外公旁系子女的孙子辈的老婆 ──────────────────────
  {
    // 外公的哥哥的儿子的儿子的老婆，比基准人年长 → 堂舅表嫂
    // 这是真实 bug 触发路径：孙清博（孙武宇之子）的老婆朱琳婷
    name: "堂舅表嫂（外公兄弟之子的孙子的老婆，比我年长）",
    fromId: "me",
    toId: "target",
    expected: "堂舅表嫂",
    members: [
      m("me", "我", "male", "2033-01-01"),
      m("f", "父", "male", "2008-01-01"),
      m("mo", "母", "female", "2010-01-01"),
      m("mgf", "外公", "male", "1982-01-01"),
      m("mggf", "外曾祖", "male", "1955-01-01"),
      m("msib", "伯外公", "male", "1951-01-01"), // 外公的哥哥
      m("cou", "堂舅之父", "male", "1975-01-01"), // msib 的儿子
      m("gcou", "堂舅", "male", "1991-01-01"), // cou 的儿子（与基准人同辈）
      m("target", "堂舅表嫂", "female", "2023-01-01"), // 比我(2033)年长 → 嫂
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
      { id: "r5", memberId: "mggf", relatedId: "msib", relationType: "child" },
      { id: "r6", memberId: "msib", relatedId: "cou", relationType: "child" },
      { id: "r7", memberId: "cou", relatedId: "gcou", relationType: "child" },
      {
        id: "r8",
        memberId: "gcou",
        relatedId: "target",
        relationType: "spouse",
      },
    ],
  },
  {
    // 外公的哥哥的儿子的儿子的老婆，丈夫比基准人年轻 → 堂舅表弟媳
    name: "堂舅表弟媳（外公兄弟之子的孙子的老婆，比我年轻）",
    fromId: "me",
    toId: "target",
    expected: "堂舅表弟媳",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("mo", "母", "female", "1967-01-01"),
      m("mgf", "外公", "male", "1942-01-01"),
      m("mggf", "外曾祖", "male", "1918-01-01"),
      m("msib", "伯外公", "male", "1938-01-01"),
      m("cou", "堂舅之父", "male", "1962-01-01"),
      m("gcou", "堂舅", "male", "1993-01-01"), // 比我(1990)年轻 → 弟 → 弟媳
      m("target", "堂舅表弟媳", "female", "1995-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "f", relatedId: "me", relationType: "child" },
      { id: "r2", memberId: "mo", relatedId: "me", relationType: "child" },
      { id: "r3", memberId: "mgf", relatedId: "mo", relationType: "child" },
      { id: "r4", memberId: "mggf", relatedId: "mgf", relationType: "child" },
      { id: "r5", memberId: "mggf", relatedId: "msib", relationType: "child" },
      { id: "r6", memberId: "msib", relatedId: "cou", relationType: "child" },
      { id: "r7", memberId: "cou", relatedId: "gcou", relationType: "child" },
      {
        id: "r8",
        memberId: "gcou",
        relatedId: "target",
        relationType: "spouse",
      },
    ],
  },
];

describe("kinship 回归-外祖家族", () => {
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
