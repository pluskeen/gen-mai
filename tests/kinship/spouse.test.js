import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m, rel } from "./helpers.js";

// 所有期望值均由 relationship.js 实际运行 calcAllTitles 后确认。
const samples = [
  {
    name: "配偶-老婆（夫视角）",
    fromId: "h",
    toId: "w",
    expected: "老婆",
    members: [
      m("h", "夫", "male", "1990-01-01"),
      m("w", "妻", "female", "1993-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "h", relatedId: "w", relationType: "spouse" },
    ],
  },
  {
    name: "配偶-老公（妻视角）",
    fromId: "w",
    toId: "h",
    expected: "老公",
    members: [
      m("h", "夫", "male", "1990-01-01"),
      m("w", "妻", "female", "1993-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "h", relatedId: "w", relationType: "spouse" },
    ],
  },
  {
    name: "配偶-前妻（divorced 边）",
    fromId: "h",
    toId: "w",
    expected: "前妻",
    members: [
      m("h", "夫", "male", "1985-01-01"),
      m("w", "妻", "female", "1988-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "h", relatedId: "w", relationType: "divorced" },
    ],
  },
  {
    name: "配偶-前夫（divorced 边）",
    fromId: "w",
    toId: "h",
    expected: "前夫",
    members: [
      m("h", "夫", "male", "1985-01-01"),
      m("w", "妻", "female", "1988-01-01"),
    ],
    relationships: [
      { id: "r1", memberId: "h", relatedId: "w", relationType: "divorced" },
    ],
  },
];

describe("kinshipCalculatorV3 回归-配偶", () => {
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

describe("kinshipCalculatorV3 配偶", () => {
  it("老婆", () => {
    const members = [m("h", "夫", "male"), m("w", "妻", "female")];
    const rels = [rel("r1", "h", "w", "spouse")];
    expect(getTitle(calcAllTitles("h", members, rels), "w")).toBe("老婆");
  });

  it("老公", () => {
    const members = [m("h", "夫", "male"), m("w", "妻", "female")];
    const rels = [rel("r1", "h", "w", "spouse")];
    expect(getTitle(calcAllTitles("w", members, rels), "h")).toBe("老公");
  });

  it("前妻", () => {
    const members = [
      m("h", "夫", "male", "1985-01-01"),
      m("w", "妻", "female", "1988-01-01"),
    ];
    const rels = [rel("r1", "h", "w", "divorced")];
    expect(getTitle(calcAllTitles("h", members, rels), "w")).toBe("前妻");
  });

  it("前夫", () => {
    const members = [
      m("h", "夫", "male", "1985-01-01"),
      m("w", "妻", "female", "1988-01-01"),
    ];
    const rels = [rel("r1", "h", "w", "divorced")];
    expect(getTitle(calcAllTitles("w", members, rels), "h")).toBe("前夫");
  });
});
