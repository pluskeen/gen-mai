import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinship/index.js";
import { m, rel } from "./helpers.js";

const union = (id, a, b, type, kind, orderA, orderB) => ({
  id,
  memberId: a,
  relatedId: b,
  relationType: type,
  attrs: { kind, orderBy: { [a]: orderA, [b]: orderB ?? 1 } },
});
const child = (id, parent, kid, type, otherParentId) => ({
  id,
  memberId: parent,
  relatedId: kid,
  relationType: type,
  attrs: otherParentId === undefined ? {} : { otherParentId },
});
const ext = (id, name, gender) => ({ ...m(id, name, gender), isSpouseMember: true });

// 张父有 正室王氏 / 侧室李氏 / 继室孙氏 / 非婚伴侣赵姑，各有（或无）子女
const members = [
  m("f", "张父", "male", "1950-01-01"),
  ext("w1", "王氏", "female"),
  ext("w2", "李氏", "female"),
  ext("w3", "孙氏", "female"),
  ext("p", "赵姑", "female"),
  m("c1", "长子", "male", "1975-01-01"),
  m("c2", "次子", "male", "1978-01-01"),
  m("c3", "三子", "male", "1980-01-01"),
  m("c4", "四女", "female", "1982-01-01"),
  m("c5", "五子", "male", "1985-01-01"),
];
const relationships = [
  union("u1", "f", "w1", "spouse", "principal", 1),
  union("u2", "f", "w2", "spouse", "concubine", 2),
  union("u3", "f", "w3", "spouse", "successor", 3),
  union("u4", "f", "p", "partner", undefined, 4),
  child("e1", "f", "c1", "son", "w1"),
  child("e2", "f", "c2", "son", "w2"),
  child("e3", "f", "c3", "son", "w3"),
  child("e4", "f", "c4", "daughter", "p"),
  child("e5", "f", "c5", "son", null),
];

const titles = (baseId, rels = relationships, mems = members) => calcAllTitles(baseId, mems, rels);
const title = (map, id) => map.get(id)?.finalResult ?? null;
const tags = (map, id) => (map.get(id)?.tags ?? []).map((t) => t.text);

describe("继亲称谓：父亲的多位妻妾", () => {
  it("庶出次子：生母为妈妈，正室为嫡母，继室为继母，伴侣另称", () => {
    const t = titles("c2");
    expect(title(t, "w2")).toBe("妈妈");
    expect(title(t, "w1")).toBe("嫡母");
    expect(title(t, "w3")).toBe("继母");
    expect(title(t, "p")).toBe("父亲的伴侣");
    expect(title(t, "f")).toBe("爸爸");
  });

  it("嫡出长子：妾为庶母", () => {
    const t = titles("c1");
    expect(title(t, "w1")).toBe("妈妈");
    expect(title(t, "w2")).toBe("庶母");
    expect(title(t, "w3")).toBe("继母");
  });

  it("母亲不详（otherParentId 为 null）：按名分称呼父亲的各位妻妾", () => {
    const t = titles("c5");
    expect(title(t, "w1")).toBe("嫡母");
    expect(title(t, "w2")).toBe("庶母");
    expect(title(t, "w3")).toBe("继母");
  });

  it("非婚伴侣所生：伴侣是妈妈，名分妻子是嫡母", () => {
    const t = titles("c4");
    expect(title(t, "p")).toBe("妈妈");
    expect(title(t, "w1")).toBe("嫡母");
  });

  it("离异的继母称前继母", () => {
    const rels = relationships.map((r) => (r.id === "u3" ? { ...r, relationType: "divorced" } : r));
    expect(title(titles("c2", rels), "w3")).toBe("前继母");
  });

  it("继室晚于生母且生母也是正室 → 继母（而非嫡母）", () => {
    const rels = [
      union("u1", "f", "w1", "spouse", "principal", 1),
      union("u2", "f", "w3", "spouse", "principal", 2),
      child("e1", "f", "c1", "son", "w1"),
    ];
    const mems = members.filter((x) => ["f", "w1", "w3", "c1"].includes(x.id));
    expect(title(titles("c1", rels, mems), "w3")).toBe("继母");
  });

  it("旧数据（亲子边无 otherParentId）保持原称呼，不做继亲判定", () => {
    const rels = [
      { id: "u1", memberId: "f", relatedId: "w1", relationType: "spouse" },
      { id: "e1", memberId: "f", relatedId: "c1", relationType: "son" },
    ];
    const mems = members.filter((x) => ["f", "w1", "c1"].includes(x.id));
    expect(title(titles("c1", rels, mems), "w1")).toBe("妈妈");
  });
});

describe("继亲称谓：母亲的多位丈夫", () => {
  const mems = [
    ext("h1", "生父", "male"),
    ext("h2", "继父甲", "male"),
    m("mo", "母亲", "female", "1960-01-01"),
    m("k", "孩子", "female", "1990-01-01"),
  ];
  const rels = [
    union("u1", "mo", "h1", "divorced", "principal", 1),
    union("u2", "mo", "h2", "spouse", "successor", 2),
    child("e1", "mo", "k", "daughter", "h1"),
  ];

  it("母亲的现任丈夫（非生父）为继父，生父为爸爸", () => {
    const t = titles("k", rels, mems);
    expect(title(t, "h1")).toBe("爸爸");
    expect(title(t, "h2")).toBe("继父");
  });
});

describe("继子女 / 庶子女 / 同夫姐妹", () => {
  it("正室视角：己出为儿子，妾所生为庶子，继室所生为继子，伴侣所生为继女", () => {
    const t = titles("w1");
    expect(title(t, "c1")).toBe("儿子");
    expect(title(t, "c2")).toBe("庶子");
    expect(title(t, "c3")).toBe("继子");
    expect(title(t, "c4")).toBe("继女");
    expect(title(t, "c5")).toBe("继子");
  });

  it("同夫的其他妻子按婚序互称姐妹", () => {
    expect(title(titles("w1"), "w2")).toBe("妹妹");
    expect(title(titles("w3"), "w1")).toBe("姐姐");
    expect(title(titles("w3"), "w2")).toBe("姐姐");
    expect(tags(titles("w3"), "w1")).toContain("同夫");
  });

  it("主线成员视角：配偶前子女称继子", () => {
    const mems = [
      m("ff", "张老", "male", "1930-01-01"),
      m("f0", "张二", "male", "1960-01-01"),
      m("g", "李三", "male", "1958-01-01"),
      ext("w", "周氏", "female"),
      m("x", "周氏之子", "male", "1985-01-01"),
    ];
    const rels = [
      union("u1", "f0", "w", "spouse", "principal", 1),
      union("u2", "g", "w", "divorced", "principal", 1),
      child("e0", "ff", "f0", "son", null),
      child("e1", "g", "x", "son", "w"),
    ];
    expect(title(titles("f0", rels, mems), "x")).toBe("继子");
  });
});

describe("称谓标签", () => {
  it("同父异母的兄弟带标签，同母所出不带", () => {
    const t = titles("c2");
    expect(title(t, "c1")).toBe("大哥");
    expect(tags(t, "c1")).toContain("同父异母");
    expect(tags(t, "c3")).toContain("同父异母");
  });

  it("庶出 / 非婚生为敏感标签", () => {
    const t = titles("c1");
    const c2 = t.get("c2").tags.find((x) => x.text === "庶出");
    const c4 = t.get("c4").tags.find((x) => x.text === "非婚生");
    expect(c2?.sensitive).toBe(true);
    expect(c4?.sensitive).toBe(true);
    expect(tags(t, "c1")).toEqual([]);
  });

  it("本人的配偶：多段婚姻标名分，伴侣称「伴侣」", () => {
    const t = titles("f");
    expect(title(t, "w1")).toBe("老婆");
    expect(tags(t, "w1")).toContain("正室");
    expect(tags(t, "w2")).toContain("侧室");
    expect(tags(t, "w3")).toContain("继室");
    expect(title(t, "p")).toBe("伴侣");
  });

  it("单段原配婚姻不加名分标签", () => {
    const mems = [m("a", "夫", "male"), m("b", "妻", "female")];
    const rels = [union("u1", "a", "b", "spouse", "principal", 1)];
    expect(tags(titles("a", rels, mems), "b")).toEqual([]);
  });
});
