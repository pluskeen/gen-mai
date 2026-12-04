import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m, rel } from "./helpers.js";

// 所有期望值均由 relationship.js 实际运行 calcAllTitles 后确认。
const samples = [
  {
    name: "姻亲-儿媳（儿子的老婆）",
    fromId: "me",
    toId: "dil",
    expected: "儿媳",
    members: [
      m("me", "我", "male", "1965-01-01"),
      m("s", "儿", "male", "1990-01-01"),
      m("dil", "儿媳", "female", "1992-01-01"),
    ],
    relationships: [
      rel("r1", "me", "s", "son"),
      rel("r2", "s", "dil", "spouse"),
    ],
  },

  {
    name: "姻亲-女婿（女儿的老公）",
    fromId: "me",
    toId: "sil",
    expected: "女婿",
    members: [
      m("me", "我", "male", "1965-01-01"),
      m("d", "女", "female", "1992-01-01"),
      m("sil", "女婿", "male", "1990-01-01"),
    ],
    relationships: [
      rel("r1", "me", "d", "daughter"),
      rel("r2", "d", "sil", "spouse"),
    ],
  },

  {
    name: "姻亲-前儿媳（儿子已离婚）",
    fromId: "me",
    toId: "xdil",
    expected: "前儿媳",
    members: [
      m("me", "我", "male", "1965-01-01"),
      m("s", "儿", "male", "1990-01-01"),
      m("xdil", "前儿媳", "female", "1992-01-01"),
    ],
    relationships: [
      rel("r1", "me", "s", "son"),
      rel("r2", "s", "xdil", "divorced"),
    ],
  },

  {
    name: "姻亲-孙媳妇（孙子的老婆）",
    fromId: "me",
    toId: "gsw",
    expected: "孙媳妇",
    members: [
      m("me", "我", "male", "1950-01-01"),
      m("s", "儿", "male", "1975-01-01"),
      m("gs", "孙", "male", "2000-01-01"),
      m("gsw", "孙媳", "female", "2002-01-01"),
    ],
    relationships: [
      rel("r1", "me", "s", "son"),
      rel("r2", "s", "gs", "son"),
      rel("r3", "gs", "gsw", "spouse"),
    ],
  },

  {
    name: "姻亲-孙女婿（孙女的老公）",
    fromId: "me",
    toId: "gdh",
    expected: "孙女婿",
    members: [
      m("me", "我", "male", "1950-01-01"),
      m("s", "儿", "male", "1975-01-01"),
      m("gd", "孙女", "female", "2002-01-01"),
      m("gdh", "孙女婿", "male", "2000-01-01"),
    ],
    relationships: [
      rel("r1", "me", "s", "son"),
      rel("r2", "s", "gd", "daughter"),
      rel("r3", "gd", "gdh", "spouse"),
    ],
  },

  {
    name: "姻亲-曾孙媳（曾孙的老婆）",
    fromId: "me",
    toId: "ggsw",
    expected: "曾孙妇",
    members: [
      m("me", "我", "male", "1930-01-01"),
      m("s", "儿", "male", "1955-01-01"),
      m("gs", "孙", "male", "1980-01-01"),
      m("ggs", "曾孙", "male", "2005-01-01"),
      m("ggsw", "曾孙媳", "female", "2006-01-01"),
    ],
    relationships: [
      rel("r1", "me", "s", "son"),
      rel("r2", "s", "gs", "son"),
      rel("r3", "gs", "ggs", "son"),
      rel("r4", "ggs", "ggsw", "spouse"),
    ],
  },

  {
    name: "姻亲-嫂子（哥哥的老婆）",
    fromId: "me",
    toId: "sistaw",
    expected: "嫂子",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("bro", "哥", "male", "1992-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("sistaw", "嫂", "female", "1993-01-01"),
    ],
    relationships: [
      rel("r1", "me", "f", "father"),
      rel("r2", "bro", "f", "father"),
      rel("r3", "bro", "sistaw", "spouse"),
    ],
  },

  {
    name: "姻亲-弟媳（弟弟的老婆）",
    fromId: "me",
    toId: "dilaw",
    expected: "弟妹",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("bro", "弟", "male", "1995-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("dilaw", "弟媳", "female", "1996-01-01"),
    ],
    relationships: [
      rel("r1", "me", "f", "father"),
      rel("r2", "bro", "f", "father"),
      rel("r3", "bro", "dilaw", "spouse"),
    ],
  },

  {
    name: "姻亲-姐夫（姐姐的老公）",
    fromId: "me",
    toId: "broinlaw",
    expected: "姐夫",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("sis", "姐", "female", "1992-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("broinlaw", "姐夫", "male", "1991-01-01"),
    ],
    relationships: [
      rel("r1", "me", "f", "father"),
      rel("r2", "sis", "f", "father"),
      rel("r3", "sis", "broinlaw", "spouse"),
    ],
  },

  {
    name: "姻亲-妹夫（妹妹的老公）",
    fromId: "me",
    toId: "broinlaw",
    expected: "妹夫",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("sis", "妹", "female", "1995-01-01"),
      m("f", "父", "male", "1965-01-01"),
      m("broinlaw", "妹夫", "male", "1994-01-01"),
    ],
    relationships: [
      rel("r1", "me", "f", "father"),
      rel("r2", "sis", "f", "father"),
      rel("r3", "sis", "broinlaw", "spouse"),
    ],
  },

  {
    name: "姻亲-姑父（父之姐的老公）",
    fromId: "me",
    toId: "uncle",
    expected: "大姑丈",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("aunt", "姑", "female", "1968-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("uncle", "姑父", "male", "1966-01-01"),
    ],
    relationships: [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gf", "father"),
      rel("r3", "aunt", "gf", "father"),
      rel("r4", "aunt", "uncle", "spouse"),
    ],
  },

  // ── spousePOV 配偶视角扩展 ───────────────────────────────────────

  {
    name: "配偶视角-岳父（老婆的爸爸）",
    fromId: "h",
    toId: "wf",
    expected: "岳父",
    members: [
      m("h", "丈夫", "male", "1990-01-01"),
      m("w", "妻子", "female", "1993-01-01"),
      m("wf", "岳父", "male", "1965-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "w", "wf", "father"),
    ],
  },

  {
    name: "配偶视角-岳母（老婆的妈妈）",
    fromId: "h",
    toId: "wm",
    expected: "岳母",
    members: [
      m("h", "丈夫", "male", "1990-01-01"),
      m("w", "妻子", "female", "1993-01-01"),
      m("wm", "岳母", "female", "1968-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "w", "wm", "mother"),
    ],
  },

  {
    name: "配偶视角-小舅子（老婆的弟弟）",
    fromId: "h",
    toId: "bro",
    expected: "小舅子",
    members: [
      m("h", "丈夫", "male", "1990-01-01"),
      m("w", "妻子", "female", "1988-01-01"),
      m("wf", "岳父", "male", "1960-01-01"),
      m("bro", "小舅子", "male", "1992-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "w", "wf", "father"),
      rel("r3", "bro", "wf", "father"),
    ],
  },

  {
    name: "配偶视角-大姑子（老公的姐姐）",
    fromId: "w",
    toId: "sis",
    expected: "大姑子",
    members: [
      m("w", "妻子", "female", "1993-01-01"),
      m("h", "丈夫", "male", "1990-01-01"),
      m("hf", "公公", "male", "1962-01-01"),
      m("sis", "大姑子", "female", "1988-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "hf", "father"),
      rel("r3", "sis", "hf", "father"),
    ],
  },

  {
    name: "配偶视角-大姑夫（老公的姐姐的老公）",
    fromId: "w",
    toId: "sish",
    expected: "大姑夫",
    members: [
      m("w", "妻子", "female", "1993-01-01"),
      m("h", "丈夫", "male", "1990-01-01"),
      m("hf", "公公", "male", "1962-01-01"),
      m("sis", "大姑子", "female", "1988-01-01"),
      m("sish", "大姑夫", "male", "1986-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "hf", "father"),
      rel("r3", "sis", "hf", "father"),
      rel("r4", "sis", "sish", "spouse"),
    ],
  },

  // ── fatherId=null 嫁入成员（有子女但无父母记录）────────────────

  {
    name: "配偶成员-公公（嫁入成员通过老公推导）",
    fromId: "w",
    toId: "hf",
    expected: "公公",
    members: [
      { ...m("w", "妻子", "female", "1993-01-01"), isSpouseMember: true },
      m("h", "丈夫", "male", "1990-01-01"),
      m("s", "儿子", "male", "2018-01-01"),
      m("hf", "公公", "male", "1962-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "s", "son"),
      rel("r3", "h", "hf", "father"),
    ],
  },

  // ── spousePOV 深层祖先递归（配偶家族曾祖/高祖及旁系）──────────

  {
    name: "配偶祖先-祖岳父（老婆的爷爷）",
    fromId: "h",
    toId: "wgf",
    expected: "祖岳父",
    members: [
      m("h", "丈夫", "male", "1990-01-01"),
      m("w", "妻子", "female", "1993-01-01"),
      m("wf", "岳父", "male", "1965-01-01"),
      m("wgf", "岳爷", "male", "1940-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "w", "wf", "father"),
      rel("r3", "wf", "wgf", "father"),
    ],
  },

  {
    name: "配偶祖先-祖岳母（老婆的奶奶，通过父亲母亲记录）",
    fromId: "h",
    toId: "wgm",
    expected: "祖岳母",
    members: [
      m("h", "丈夫", "male", "1990-01-01"),
      m("w", "妻子", "female", "1993-01-01"),
      m("wf", "岳父", "male", "1965-01-01"),
      m("wgm", "岳奶", "female", "1942-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "wf", "w", "daughter"),
      rel("r3", "wgm", "wf", "son"),
    ],
  },

  {
    name: "配偶祖先-曾祖岳父（老婆的曾祖父）",
    fromId: "h",
    toId: "wggf",
    expected: "曾祖岳父",
    members: [
      m("h", "丈夫", "male", "1990-01-01"),
      m("w", "妻子", "female", "1993-01-01"),
      m("wf", "岳父", "male", "1965-01-01"),
      m("wgf", "岳爷", "male", "1940-01-01"),
      m("wggf", "曾岳爷", "male", "1915-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "w", "wf", "father"),
      rel("r3", "wf", "wgf", "father"),
      rel("r4", "wgf", "wggf", "father"),
    ],
  },

  {
    name: "配偶祖先旁系-妻姑曾祖母（老婆的曾祖父的姐姐）",
    fromId: "h",
    toId: "wggfsis",
    expected: "妻姑曾祖母",
    members: [
      m("h", "丈夫", "male", "1990-01-01"),
      m("w", "妻子", "female", "1993-01-01"),
      m("wf", "岳父", "male", "1965-01-01"),
      m("wgf", "岳爷", "male", "1940-01-01"),
      m("wggf", "曾岳爷", "male", "1915-01-01"),
      m("wgggf", "高岳爷", "male", "1888-01-01"),
      m("wggfsis", "曾岳爷的姐", "female", "1912-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "w", "wf", "father"),
      rel("r3", "wf", "wgf", "father"),
      rel("r4", "wgf", "wggf", "father"),
      rel("r5", "wggf", "wgggf", "father"),
      rel("r6", "wggfsis", "wgggf", "father"),
    ],
  },

  {
    name: "配偶祖先旁系配偶-妻姑曾祖父（曾祖父姐姐的老公）",
    fromId: "h",
    toId: "wggfsish",
    expected: "妻姑曾祖父",
    members: [
      m("h", "丈夫", "male", "1990-01-01"),
      m("w", "妻子", "female", "1993-01-01"),
      m("wf", "岳父", "male", "1965-01-01"),
      m("wgf", "岳爷", "male", "1940-01-01"),
      m("wggf", "曾岳爷", "male", "1915-01-01"),
      m("wgggf", "高岳爷", "male", "1888-01-01"),
      m("wggfsis", "曾岳爷的姐", "female", "1912-01-01"),
      m("wggfsish", "曾岳爷的姐夫", "male", "1910-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "w", "wf", "father"),
      rel("r3", "wf", "wgf", "father"),
      rel("r4", "wgf", "wggf", "father"),
      rel("r5", "wggf", "wgggf", "father"),
      rel("r6", "wggfsis", "wgggf", "father"),
      rel("r7", "wggfsis", "wggfsish", "spouse"),
    ],
  },

  {
    // 老公的妹妹 → 小姑子
    name: "配偶视角-小姑子（老公的妹妹）",
    fromId: "w",
    toId: "sis",
    expected: "小姑子",
    members: [
      m("w", "妻子", "female", "1993-01-01"),
      m("h", "丈夫", "male", "1990-01-01"),
      m("hf", "公公", "male", "1962-01-01"),
      m("sis", "小姑子", "female", "1995-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "hf", "father"),
      rel("r3", "sis", "hf", "father"),
    ],
  },

  {
    // 老公的弟弟 → 小叔子
    name: "配偶视角-小叔子（老公的弟弟）",
    fromId: "w",
    toId: "bro",
    expected: "小叔子",
    members: [
      m("w", "妻子", "female", "1993-01-01"),
      m("h", "丈夫", "male", "1990-01-01"),
      m("hf", "公公", "male", "1962-01-01"),
      m("bro", "小叔子", "male", "1994-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "hf", "father"),
      rel("r3", "bro", "hf", "father"),
    ],
  },

  {
    // 老公有哥哥(1985)和弟弟(1995)，妻视角各为大伯子/小叔子
    name: "配偶视角-大伯子+小叔子（老公有哥有弟）",
    fromId: "w",
    toId: "b1",
    expected: "大伯子",
    members: [
      m("w", "妻子", "female", "1993-01-01"),
      m("h", "丈夫", "male", "1990-01-01"),
      m("hf", "公公", "male", "1962-01-01"),
      m("b1", "大伯子", "male", "1985-01-01"),
      m("b2", "小叔子", "male", "1995-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "hf", "father"),
      rel("r3", "b1", "hf", "father"),
      rel("r4", "b2", "hf", "father"),
    ],
  },

  {
    // 同上场景，b2=小叔子
    name: "配偶视角-大伯子+小叔子（老公有哥有弟）-小叔子侧",
    fromId: "w",
    toId: "b2",
    expected: "小叔子",
    members: [
      m("w", "妻子", "female", "1993-01-01"),
      m("h", "丈夫", "male", "1990-01-01"),
      m("hf", "公公", "male", "1962-01-01"),
      m("b1", "大伯子", "male", "1985-01-01"),
      m("b2", "小叔子", "male", "1995-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "hf", "father"),
      rel("r3", "b1", "hf", "father"),
      rel("r4", "b2", "hf", "father"),
    ],
  },

  {
    // 老婆有姐姐(1986)和妹妹(1993)，夫视角各为大姨子/小姨子
    name: "配偶视角-大姨子（老婆的姐姐）",
    fromId: "h",
    toId: "s1",
    expected: "大姨子",
    members: [
      m("h", "丈夫", "male", "1988-01-01"),
      m("w", "妻子", "female", "1990-01-01"),
      m("wf", "岳父", "male", "1962-01-01"),
      m("s1", "大姨子", "female", "1986-01-01"),
      m("s2", "小姨子", "female", "1993-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "w", "wf", "father"),
      rel("r3", "s1", "wf", "father"),
      rel("r4", "s2", "wf", "father"),
    ],
  },

  {
    // 同上场景，s2=小姨子
    name: "配偶视角-小姨子（老婆的妹妹）",
    fromId: "h",
    toId: "s2",
    expected: "小姨子",
    members: [
      m("h", "丈夫", "male", "1988-01-01"),
      m("w", "妻子", "female", "1990-01-01"),
      m("wf", "岳父", "male", "1962-01-01"),
      m("s1", "大姨子", "female", "1986-01-01"),
      m("s2", "小姨子", "female", "1993-01-01"),
    ],
    relationships: [
      rel("r1", "h", "w", "spouse"),
      rel("r2", "w", "wf", "father"),
      rel("r3", "s1", "wf", "father"),
      rel("r4", "s2", "wf", "father"),
    ],
  },

  {
    // isSpouseMember: true 时，即便妻子有自己父母记录，也走老公路径
    // → 公公可达，自己父亲不可达
    name: "isSpouseMember-显式标记：有自己父母记录仍走配偶路径",
    fromId: "w",
    toId: "hf",
    expected: "公公",
    members: [
      { ...m("w", "妻子", "female", "1993-01-01"), isSpouseMember: true },
      m("h", "丈夫", "male", "1990-01-01"),
      m("hf", "公公", "male", "1962-01-01"),
      m("wf", "岳父", "male", "1964-01-01"), // w 的亲生父亲
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "hf", "father"),
      rel("r3", "w", "wf", "father"), // w 有父亲记录，但 isSpouseMember 优先
    ],
  },

  {
    // isSpouseMember: true + 有自己父亲 → 自己父亲不可达（被配偶路径屏蔽）
    name: "isSpouseMember-显式标记：自己父亲不可达",
    fromId: "w",
    toId: "wf",
    expected: null,
    members: [
      { ...m("w", "妻子", "female", "1993-01-01"), isSpouseMember: true },
      m("h", "丈夫", "male", "1990-01-01"),
      m("hf", "公公", "male", "1962-01-01"),
      m("wf", "岳父", "male", "1964-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "hf", "father"),
      rel("r3", "w", "wf", "father"),
    ],
  },

  {
    // 显式认领名单非空：未认领的配偶子女 → 继子
    name: "继子女-未认领显示继子",
    fromId: "w",
    toId: "step",
    expected: "继子",
    members: [
      { ...m("w", "妻子", "female", "1993-01-01"), isSpouseMember: true, biologicalChildIds: ["own"] },
      m("h", "丈夫", "male", "1990-01-01"),
      m("own", "亲生子", "male", "2015-01-01"),
      m("step", "继子", "male", "2012-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "own", "son"),
      rel("r3", "h", "step", "son"),
    ],
  },
  {
    // 同上场景，已认领子女仍显示儿子
    name: "继子女-已认领仍显示儿子",
    fromId: "w",
    toId: "own",
    expected: "儿子",
    members: [
      { ...m("w", "妻子", "female", "1993-01-01"), isSpouseMember: true, biologicalChildIds: ["own"] },
      m("h", "丈夫", "male", "1990-01-01"),
      m("own", "亲生子", "male", "2015-01-01"),
      m("step", "继子", "male", "2012-01-01"),
    ],
    relationships: [
      rel("r1", "w", "h", "spouse"),
      rel("r2", "h", "own", "son"),
      rel("r3", "h", "step", "son"),
    ],
  },
];

describe("kinshipCalculatorV3 回归-姻亲", () => {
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

describe("kinshipCalculatorV3 配偶入族", () => {
  it("配偶入族：公公（老公的爸爸）", () => {
    // 王氏（无父母记录）娶入张家，老公张三有父亲
    const members = [
      m("wife", "王氏", "female"),
      m("hub", "张三", "male"),
      m("fil", "张父", "male", "1960-01-01"),
    ];
    const rels = [
      rel("r1", "hub", "wife", "spouse"),
      rel("r2", "hub", "fil", "father"),
    ];
    expect(getTitle(calcAllTitles("wife", members, rels), "fil")).toBe("公公");
  });

  it("配偶入族：婆婆（老公的妈妈）", () => {
    const members = [
      m("wife", "王氏", "female"),
      m("hub", "张三", "male"),
      m("mil", "张母", "female", "1963-01-01"),
    ];
    const rels = [
      rel("r1", "hub", "wife", "spouse"),
      rel("r2", "hub", "mil", "mother"),
    ];
    expect(getTitle(calcAllTitles("wife", members, rels), "mil")).toBe("婆婆");
  });

  it("配偶入族：老公的兄弟为大伯/小叔", () => {
    const members = [
      m("wife", "王氏", "female"),
      m("hub", "张三", "male", "1990-01-01"),
      m("bro", "张大", "male", "1988-01-01"), // 老公的哥哥 → 大伯
      m("f", "张父", "male", "1960-01-01"),
    ];
    const rels = [
      rel("r1", "hub", "wife", "spouse"),
      rel("r2", "hub", "f", "father"),
      rel("r3", "bro", "f", "father"),
    ];
    // 老公的哥哥对老婆来说是"大伯"
    const title = getTitle(calcAllTitles("wife", members, rels), "bro");
    expect(title).toBeTruthy();
  });

  it("配偶入族有子女：子女可达", () => {
    const members = [
      m("wife", "王氏", "female"),
      m("hub", "张三", "male"),
      m("child", "张小", "male", "2015-01-01"),
    ];
    const rels = [
      rel("r1", "hub", "wife", "spouse"),
      rel("r2", "hub", "child", "son"),
      rel("r3", "wife", "child", "son"),
    ];
    expect(getTitle(calcAllTitles("wife", members, rels), "child")).toBe(
      "儿子",
    );
  });

  it("配偶入族无存续配偶：只走子女", () => {
    // 李氏已与张三离婚，无存续配偶，但有子女
    const members = [
      m("ex", "李氏", "female"),
      m("hub", "张三", "male"),
      m("child", "张小", "male", "2010-01-01"),
      m("fil", "张父", "male", "1960-01-01"),
    ];
    const rels = [
      rel("r1", "hub", "ex", "divorced"),
      rel("r2", "hub", "child", "son"),
      rel("r3", "ex", "child", "son"),
      rel("r4", "hub", "fil", "father"),
    ];
    // 子女可达
    expect(getTitle(calcAllTitles("ex", members, rels), "child")).toBe("儿子");
    // 张父（前夫的父亲）不可达
    expect(getTitle(calcAllTitles("ex", members, rels), "fil")).toBeNull();
  });

  it("共同配偶：李氏视角下王氏留空", () => {
    // 张三有前妻李氏（已离）和现任王氏（存续），两人互相应留空
    const members = [
      m("hub", "张三", "male"),
      m("ex", "李氏", "female"),
      m("cur", "王氏", "female"),
    ];
    const rels = [
      rel("r1", "hub", "ex", "divorced"),
      rel("r2", "hub", "cur", "spouse"),
    ];
    expect(getTitle(calcAllTitles("ex", members, rels), "cur")).toBeNull();
    expect(getTitle(calcAllTitles("cur", members, rels), "ex")).toBeNull();
  });
});
