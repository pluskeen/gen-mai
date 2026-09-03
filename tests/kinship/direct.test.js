import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m, rel } from "./helpers.js";

// 所有期望值均由 relationship.js 实际运行 calcAllTitles 后确认。
const samples = [
  {
    name: "直系-爸爸",
    fromId: "me",
    toId: "f",
    expected: "爸爸",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
    ],
  },
  {
    name: "直系-妈妈",
    fromId: "me",
    toId: "mo",
    expected: "妈妈",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("mo", "母", "female", "1972-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "mo", relationType: "mother" },
    ],
  },
  {
    name: "直系-儿子",
    fromId: "me",
    toId: "s",
    expected: "儿子",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("s", "儿", "male", "2018-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "s", relationType: "son" },
    ],
  },
  {
    name: "直系-女儿",
    fromId: "me",
    toId: "d",
    expected: "女儿",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("d", "女", "female", "2019-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "d", relationType: "daughter" },
    ],
  },
  {
    name: "直系-爷爷",
    fromId: "me",
    toId: "gf",
    expected: "爷爷",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gf", relationType: "father" },
    ],
  },
  {
    name: "直系-奶奶",
    fromId: "me",
    toId: "gm",
    expected: "奶奶",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gm", "奶", "female", "1948-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "f", relatedId: "gm", relationType: "mother" },
    ],
  },
  {
    name: "直系-孙子（经儿子）",
    fromId: "me",
    toId: "gs",
    expected: "孙子",
    members: [
      m("me", "我", "male", "1970-01-01"),
      m("s", "儿", "male", "1995-01-01"),
      m("gs", "孙", "male", "2020-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "s", relationType: "son" },
      { id: "r2", memberId: "s", relatedId: "gs", relationType: "son" },
    ],
  },
  {
    name: "直系-孙女（经儿子）",
    fromId: "me",
    toId: "gd",
    expected: "孙女",
    members: [
      m("me", "我", "male", "1970-01-01"),
      m("s", "儿", "male", "1995-01-01"),
      m("gd", "孙女", "female", "2020-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "s", relationType: "son" },
      { id: "r2", memberId: "s", relatedId: "gd", relationType: "daughter" },
    ],
  },
  {
    name: "直系-孙子（经女儿，V3返回正确的外孙）",
    fromId: "me",
    toId: "gs",
    expected: "外孙",
    members: [
      m("me", "我", "female", "1970-01-01"),
      m("d", "女", "female", "1995-01-01"),
      m("gs", "外孙", "male", "2020-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "d", relationType: "daughter" },
      { id: "r2", memberId: "d", relatedId: "gs", relationType: "son" },
    ],
  },
];

describe("kinshipCalculatorV3 回归-直系", () => {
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

describe("kinshipCalculatorV3 直系", () => {
  it("本人", () => {
    const members = [m("me", "我", "male")];
    expect(getTitle(calcAllTitles("me", members, []), "me")).toBe("本人");
  });

  it("爸爸", () => {
    const members = [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
    ];
    const rels = [rel("r1", "me", "f", "father")];
    expect(getTitle(calcAllTitles("me", members, rels), "f")).toBe("爸爸");
  });

  it("妈妈", () => {
    const members = [
      m("me", "我", "male", "1995-01-01"),
      m("mo", "母", "female", "1972-01-01"),
    ];
    const rels = [rel("r1", "me", "mo", "mother")];
    expect(getTitle(calcAllTitles("me", members, rels), "mo")).toBe("妈妈");
  });

  it("儿子", () => {
    const members = [
      m("me", "我", "male", "1990-01-01"),
      m("s", "儿", "male", "2018-01-01"),
    ];
    const rels = [rel("r1", "me", "s", "son")];
    expect(getTitle(calcAllTitles("me", members, rels), "s")).toBe("儿子");
  });

  it("女儿", () => {
    const members = [
      m("me", "我", "male", "1990-01-01"),
      m("d", "女", "female", "2019-01-01"),
    ];
    const rels = [rel("r1", "me", "d", "daughter")];
    expect(getTitle(calcAllTitles("me", members, rels), "d")).toBe("女儿");
  });

  it("爷爷", () => {
    const members = [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
    ];
    const rels = [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gf", "father"),
    ];
    expect(getTitle(calcAllTitles("me", members, rels), "gf")).toBe("爷爷");
  });

  it("奶奶", () => {
    const members = [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gm", "奶", "female", "1947-01-01"),
    ];
    const rels = [
      rel("r1", "me", "f", "father"),
      rel("r2", "me", "gm", "mother"),
    ];
    // 通过父亲的母亲
    const rels2 = [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gm", "mother"),
    ];
    expect(getTitle(calcAllTitles("me", members, rels2), "gm")).toBe("奶奶");
  });

  it("外公", () => {
    const members = [
      m("me", "我", "male", "1995-01-01"),
      m("mo", "母", "female", "1970-01-01"),
      m("mgf", "外公", "male", "1945-01-01"),
    ];
    const rels = [
      rel("r1", "me", "mo", "mother"),
      rel("r2", "mo", "mgf", "father"),
    ];
    expect(getTitle(calcAllTitles("me", members, rels), "mgf")).toBe("外公");
  });

  it("孙子", () => {
    const members = [
      m("me", "我", "male", "1970-01-01"),
      m("s", "儿", "male", "1995-01-01"),
      m("gs", "孙", "male", "2020-01-01"),
    ];
    const rels = [rel("r1", "me", "s", "son"), rel("r2", "s", "gs", "son")];
    expect(getTitle(calcAllTitles("me", members, rels), "gs")).toBe("孙子");
  });

  it("曾祖父", () => {
    const members = [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("ggf", "曾祖", "male", "1920-01-01"),
    ];
    const rels = [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gf", "father"),
      rel("r3", "gf", "ggf", "father"),
    ];
    expect(getTitle(calcAllTitles("me", members, rels), "ggf")).toBeTruthy();
  });
});
