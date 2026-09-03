import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m, rel } from "./helpers.js";

// 所有期望值均由 relationship.js 实际运行 calcAllTitles 后确认。
const samples = [
  // 无生日：返回多候选，finalResult 为 '哥哥 / 弟弟'
  {
    name: "兄弟-哥哥或弟弟（无生日，两候选）",
    fromId: "me",
    toId: "bro",
    expected: "哥哥 / 弟弟",
    members: [
      m("me", "我", "male", null),
      m("bro", "兄弟", "male", null),
      m("f", "父", "male", "1965-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "bro", relatedId: "f", relationType: "father" },
    ],
  },
  {
    name: "兄弟姐妹-姐姐或妹妹（无生日，两候选）",
    fromId: "me",
    toId: "sis",
    expected: "姐姐 / 妹妹",
    members: [
      m("me", "我", "male", null),
      m("sis", "姐妹", "female", null),
      m("f", "父", "male", "1965-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "sis", relatedId: "f", relationType: "father" },
    ],
  },
  // 有生日：全部有生日时按同性排行，rank=1 elder → '大哥'
  {
    name: "兄弟-大哥（有生日，唯一兄）",
    fromId: "me",
    toId: "bro",
    expected: "大哥",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("bro", "兄", "male", "1992-01-01"),
      m("f", "父", "male", "1970-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "bro", relatedId: "f", relationType: "father" },
    ],
  },
  {
    // rank=2 younger → '二弟'
    name: "兄弟-二弟（有生日，唯一弟）",
    fromId: "me",
    toId: "bro",
    expected: "二弟",
    members: [
      m("me", "我", "male", "1990-01-01"),
      m("bro", "弟", "male", "1995-01-01"),
      m("f", "父", "male", "1965-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "bro", relatedId: "f", relationType: "father" },
    ],
  },
  {
    name: "兄弟姐妹-大姐（有生日，唯一姐）",
    fromId: "me",
    toId: "sis",
    expected: "大姐",
    members: [
      m("me", "我", "male", "1995-01-01"),
      m("sis", "姐", "female", "1992-01-01"),
      m("f", "父", "male", "1970-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "me", relatedId: "f", relationType: "father" },
      { id: "r2", memberId: "sis", relatedId: "f", relationType: "father" },
    ],
  },
];

describe("kinshipCalculatorV3 回归-兄弟姐妹", () => {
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

describe("kinshipCalculatorV3 兄弟姐妹", () => {
  it("大哥（全有生日，排行1）", () => {
    const members = [
      m("me", "我", "male", "1995-01-01"),
      m("bro", "兄", "male", "1992-01-01"),
      m("f", "父", "male", "1970-01-01"),
    ];
    const rels = [
      rel("r1", "me", "f", "father"),
      rel("r2", "bro", "f", "father"),
    ];
    expect(getTitle(calcAllTitles("me", members, rels), "bro")).toBe("大哥");
  });

  it("弟弟（有生日，无排行）", () => {
    const members = [
      m("me", "我", "male", "1990-01-01"),
      m("bro", "弟", "male", "1995-01-01"),
      m("f", "父", "male", "1965-01-01"),
    ];
    const rels = [
      rel("r1", "me", "f", "father"),
      rel("r2", "bro", "f", "father"),
    ];
    // 只有两兄弟都有生日，但父亲无生日不影响
    const title = getTitle(calcAllTitles("me", members, rels), "bro");
    expect(["弟弟", "二弟"]).toContain(title);
  });

  it("无生日时返回哥哥或弟弟（含 /）", () => {
    const members = [
      m("me", "我", "male", null),
      m("bro", "兄弟", "male", null),
      m("f", "父", "male", "1965-01-01"),
    ];
    const rels = [
      rel("r1", "me", "f", "father"),
      rel("r2", "bro", "f", "father"),
    ];
    const title = getTitle(calcAllTitles("me", members, rels), "bro");
    expect(title).toMatch(/哥哥|弟弟/);
  });
});
