import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinship/index.js";
import { m, rel } from "./helpers.js";

const union = (id, a, b, type, orderA, orderB) => ({
  id,
  memberId: a,
  relatedId: b,
  relationType: type,
  attrs: { orderBy: { [a]: orderA, [b]: orderB ?? 1 } },
});
const child = (id, parent, kid, type, otherParentId) => ({
  id,
  memberId: parent,
  relatedId: kid,
  relationType: type,
  attrs: otherParentId === undefined ? {} : { otherParentId },
});
const ext = (id, name, gender) => ({ ...m(id, name, gender), isSpouseMember: true });

// 张父 一婚王氏 / 二婚李氏 / 三婚孙氏（多段婚姻并存）/ 非婚伴侣赵姑，各有（或无）子女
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
  union("u1", "f", "w1", "spouse", 1),
  union("u2", "f", "w2", "spouse", 2),
  union("u3", "f", "w3", "spouse", 3),
  union("u4", "f", "p", "partner", 4),
  child("e1", "f", "c1", "child", "w1"),
  child("e2", "f", "c2", "child", "w2"),
  child("e3", "f", "c3", "child", "w3"),
  child("e4", "f", "c4", "child", "p"),
  child("e5", "f", "c5", "child", null),
];

const titles = (baseId, rels = relationships, mems = members) => calcAllTitles(baseId, mems, rels);
const title = (map, id) => map.get(id)?.finalResult ?? null;
const tags = (map, id) => (map.get(id)?.tags ?? []).map((t) => t.text);

describe("继亲称谓：父亲的多位妻子", () => {
  it("次子：生母为妈妈，父亲的其他妻子不论先后都是继母，伴侣另称", () => {
    const t = titles("c2");
    expect(title(t, "w2")).toBe("妈妈");
    expect(title(t, "w1")).toBe("继母");
    expect(title(t, "w3")).toBe("继母");
    expect(title(t, "p")).toBe("父亲的伴侣");
    expect(title(t, "f")).toBe("爸爸");
  });

  it("长子：后娶的各位妻子为继母", () => {
    const t = titles("c1");
    expect(title(t, "w1")).toBe("妈妈");
    expect(title(t, "w2")).toBe("继母");
    expect(title(t, "w3")).toBe("继母");
  });

  it("母亲不详（otherParentId 为 null）：父亲的各位妻子都是继母", () => {
    const t = titles("c5");
    expect(title(t, "w1")).toBe("继母");
    expect(title(t, "w2")).toBe("继母");
    expect(title(t, "w3")).toBe("继母");
  });

  it("非婚伴侣所生：伴侣是妈妈，父亲的妻子是继母", () => {
    const t = titles("c4");
    expect(title(t, "p")).toBe("妈妈");
    expect(title(t, "w1")).toBe("继母");
  });

  it("继亲称谓不带名分类标签", () => {
    const t = titles("c2");
    for (const id of ["w1", "w3"]) {
      expect(tags(t, id).some((x) => /正室|侧室|继室|平妻|原配/.test(x))).toBe(false);
    }
  });

  it("离异的继母称前继母", () => {
    const rels = relationships.map((r) => (r.id === "u3" ? { ...r, relationType: "divorced" } : r));
    expect(title(titles("c2", rels), "w3")).toBe("前继母");
  });

  it("生母之前娶的妻子同样称继母", () => {
    const rels = [
      union("u1", "f", "w1", "divorced", 1),
      union("u2", "f", "w3", "spouse", 2),
      child("e1", "f", "c1", "child", "w3"),
    ];
    const mems = members.filter((x) => ["f", "w1", "w3", "c1"].includes(x.id));
    const t = titles("c1", rels, mems);
    expect(title(t, "w3")).toBe("妈妈");
    expect(title(t, "w1")).toBe("前继母");
  });

  it("旧数据（亲子边无 otherParentId）保持原称呼，不做继亲判定", () => {
    const rels = [
      { id: "u1", memberId: "f", relatedId: "w1", relationType: "spouse" },
      { id: "e1", memberId: "f", relatedId: "c1", relationType: "child" },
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
    union("u1", "mo", "h1", "divorced", 1),
    union("u2", "mo", "h2", "spouse", 2),
    child("e1", "mo", "k", "child", "h1"),
  ];

  it("母亲的现任丈夫（非生父）为继父，生父为爸爸", () => {
    const t = titles("k", rels, mems);
    expect(title(t, "h1")).toBe("爸爸");
    expect(title(t, "h2")).toBe("继父");
  });
});

describe("继子女 / 同夫姐妹", () => {
  it("一婚妻子视角：己出为儿子，丈夫与其他妻子 / 伴侣所生的都是继子女", () => {
    const t = titles("w1");
    expect(title(t, "c1")).toBe("儿子");
    expect(title(t, "c2")).toBe("继子");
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
      union("u1", "f0", "w", "spouse", 1),
      union("u2", "g", "w", "divorced", 1),
      child("e0", "ff", "f0", "child", null),
      child("e1", "g", "x", "child", "w"),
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

  it("只有伴侣所生子女带「非婚生」敏感标签；其他妻子所生不再标庶出", () => {
    const t = titles("c1");
    const c4 = t.get("c4").tags.find((x) => x.text === "非婚生");
    expect(c4?.sensitive).toBe(true);
    expect(tags(t, "c2")).not.toContain("庶出");
    expect(tags(t, "c3")).not.toContain("庶出");
    expect(tags(t, "c1")).toEqual([]);
  });

  it("旧数据里的手动出身标注（legitimacy）不再生效", () => {
    const withLegit = (edgeId, legitimacy) =>
      relationships.map((r) => (r.id === edgeId ? { ...r, attrs: { ...r.attrs, legitimacy } } : r));
    expect(tags(titles("c1", withLegit("e5", "illegitimate")), "c5")).not.toContain("非婚生");
    expect(tags(titles("c1", withLegit("e2", "secondary")), "c2")).not.toContain("庶出");
    expect(tags(titles("c1", withLegit("e4", "legitimate")), "c4")).toContain("非婚生");
  });

  it("本人的配偶：多段婚姻按先后标一婚 / 二婚 / 三婚，伴侣称「伴侣」", () => {
    const t = titles("f");
    expect(title(t, "w1")).toBe("老婆");
    expect(tags(t, "w1")).toEqual(["一婚"]);
    expect(tags(t, "w2")).toEqual(["二婚"]);
    expect(tags(t, "w3")).toEqual(["三婚"]);
    expect(title(t, "p")).toBe("伴侣");
  });

  it("单段婚姻不加婚序标签", () => {
    const mems = [m("a", "夫", "male"), m("b", "妻", "female")];
    const rels = [union("u1", "a", "b", "spouse", 1)];
    expect(tags(titles("a", rels, mems), "b")).toEqual([]);
  });
});

describe("一妻多夫", () => {
  // 外来的妻子 w 先后嫁给兄弟 h1、h2，各生一子
  const mems = [
    m("ff", "公公", "male", "1930-01-01"),
    m("h1", "夫甲", "male", "1955-01-01"),
    m("h2", "夫乙", "male", "1958-01-01"),
    ext("w", "妻", "female"),
    m("k1", "甲子", "male", "1980-01-01"),
    m("k2", "乙子", "male", "1983-01-01"),
  ];
  const rels = [
    child("e0", "ff", "h1", "child", null),
    child("e00", "ff", "h2", "child", null),
    union("u1", "h1", "w", "spouse", 1, 1),
    union("u2", "h2", "w", "spouse", 1, 2),
    child("e1", "h1", "k1", "child", "w"),
    child("e2", "h2", "k2", "child", "w"),
  ];

  it("妻子视角：两位丈夫各自的亲生子女都是儿子", () => {
    const t = titles("w", rels, mems);
    expect(title(t, "k1")).toBe("儿子");
    expect(title(t, "k2")).toBe("儿子");
    expect(title(t, "h1")).toBe("老公");
    expect(title(t, "h2")).toBe("老公");
    expect(title(t, "ff")).toBe("公公");
  });

  it("子女视角：母亲不变，母亲的另一位丈夫为继父，异父兄弟带「同母异父」标签", () => {
    const t = titles("k1", rels, mems);
    expect(title(t, "w")).toBe("妈妈");
    expect(title(t, "h1")).toBe("爸爸");
    expect(title(t, "h2")).toBe("继父");
    expect(title(t, "k2")).toBe("二弟"); // 按母亲名下子女排行
    expect(tags(t, "k2")).toContain("同母异父");
  });

  it("丈夫视角：妻子为老婆，妻子与别人所生的孩子仍可达（继子）", () => {
    const mems2 = [
      m("ff", "公公", "male"),
      m("h1", "夫甲", "male"),
      m("g", "邻家", "male"),
      m("gg", "邻家父", "male"),
      ext("w", "妻", "female"),
      m("k2", "乙子", "male"),
    ];
    const rels2 = [
      child("a", "ff", "h1", "child", null),
      child("b", "gg", "g", "child", null),
      union("u1", "h1", "w", "spouse", 1, 1),
      union("u2", "g", "w", "spouse", 1, 2),
      child("e2", "g", "k2", "child", "w"),
    ];
    const t = titles("h1", rels2, mems2);
    expect(title(t, "w")).toBe("老婆");
    expect(title(t, "k2")).toBe("继子");
  });
});

describe("继亲称谓的其他组合", () => {
  it("母亲后嫁的丈夫（非生父）称继父", () => {
    const mems = [
      m("mo", "母", "female", "1955-01-01"),
      ext("h1", "生父", "male"),
      ext("h2", "后夫", "male"),
      m("k", "子", "male", "1980-01-01"),
    ];
    const rels = [
      union("u1", "mo", "h1", "divorced", 1),
      union("u2", "mo", "h2", "spouse", 2),
      child("e", "mo", "k", "child", "h1"),
    ];
    expect(title(titles("k", rels, mems), "h2")).toBe("继父");
  });

  it("母亲的非婚伴侣（非生父）称「母亲的伴侣」", () => {
    const mems = [
      m("mo", "母", "female"),
      ext("h1", "生父", "male"),
      ext("pt", "伴侣乙", "male"),
      m("k", "子", "male"),
    ];
    const rels = [
      union("u1", "mo", "h1", "spouse", 1),
      union("u2", "mo", "pt", "partner", 2),
      child("e", "mo", "k", "child", "h1"),
    ];
    expect(title(titles("k", rels, mems), "pt")).toBe("母亲的伴侣");
  });

  it("养子的养母（养父的妻子，被登记为另一方）仍称妈妈", () => {
    const mems = [m("f", "养父", "male"), ext("a", "元配", "female"), ext("b", "养母", "female"), m("k", "养子", "male")];
    const rels = [
      union("u1", "f", "a", "spouse", 1),
      union("u2", "f", "b", "spouse", 2),
      child("e", "f", "k", "adopted_child", "b"),
    ];
    const t = titles("k", rels, mems);
    expect(title(t, "b")).toBe("妈妈");
    expect(title(t, "a")).toBe("继母");
  });

  it("没有任何结合记录的亲子边：不抛错、不产生继亲称谓", () => {
    const mems = [m("f", "父", "male"), m("c", "子", "male")];
    const rels = [child("e", "f", "c", "child", null)];
    const t = titles("c", rels, mems);
    expect(title(t, "f")).toBe("爸爸");
    expect(tags(t, "f")).toEqual([]);
  });
});

describe("一妻多夫：两位丈夫不是兄弟", () => {
  const mems = [
    m("ff", "甲父", "male", "1930-01-01"),
    m("g", "乙父", "male", "1932-01-01"),
    m("h1", "夫甲", "male", "1955-01-01"),
    m("h2", "夫乙", "male", "1958-01-01"),
    ext("w", "妻", "female"),
    m("k1", "甲子", "male", "1980-01-01"),
    m("k2", "乙子", "male", "1983-01-01"),
  ];
  const rels = [
    child("a", "ff", "h1", "child", null),
    child("b", "g", "h2", "child", null),
    union("u1", "h1", "w", "spouse", 1, 1),
    union("u2", "h2", "w", "spouse", 1, 2),
    child("e1", "h1", "k1", "child", "w"),
    child("e2", "h2", "k2", "child", "w"),
  ];

  it("妻子视角：两边的公公都能称呼，两位丈夫各自的兄弟互不串线", () => {
    const t = titles("w", rels, mems);
    expect(title(t, "ff")).toBe("公公");
    expect(title(t, "g")).toBe("公公");
    expect(title(t, "k1")).toBe("儿子");
    expect(title(t, "k2")).toBe("儿子");
  });

  it("乙子视角：爷爷是乙父，母亲的前夫（夫甲）为继父，甲子为同母异父的哥哥", () => {
    const t = titles("k2", rels, mems);
    expect(title(t, "g")).toBe("爷爷");
    expect(title(t, "h2")).toBe("爸爸");
    expect(title(t, "h1")).toBe("继父");
    expect(title(t, "w")).toBe("妈妈");
    expect(tags(t, "k1")).toContain("同母异父");
    expect(title(t, "k1")).toMatch(/哥/);
  });
});

describe("祖辈的继配偶", () => {
  // 一夫多妻：张父 一婚王氏(生父之母) / 二婚李氏 / 三婚孙氏 / 非婚伴侣赵姑；长子是王氏所生，长孙是长子之子
  const gMembers = [
    m("f", "张父", "male", "1950-01-01"),
    ext("w1", "王氏", "female"),
    ext("w2", "李氏", "female"),
    ext("w3", "孙氏", "female"),
    ext("p", "赵姑", "female"),
    m("a", "长子", "male", "1975-01-01"),
    m("g", "长孙", "male", "2002-01-01"),
  ];
  const gRels = [
    union("u1", "f", "w1", "spouse", 1),
    union("u2", "f", "w2", "spouse", 2),
    union("u3", "f", "w3", "spouse", 3),
    union("u4", "f", "p", "partner", 4),
    child("e1", "f", "a", "child", "w1"),
    child("e2", "a", "g", "child", null),
  ];

  it("一夫多妻：亲奶奶仍是奶奶，祖父的其他妻子为继祖母，伴侣为祖父的伴侣", () => {
    const t = titles("g", gRels, gMembers);
    expect(title(t, "w1")).toBe("奶奶");
    expect(title(t, "w2")).toBe("继祖母");
    expect(tags(t, "w2")).toEqual([]);
    expect(title(t, "w3")).toBe("继祖母");
    expect(title(t, "p")).toBe("祖父的伴侣");
    expect(title(t, "f")).toBe("爷爷");
  });

  it("亲子边未写明另一方的旧数据：保持原称谓，不做继亲判定", () => {
    const legacy = gRels.map((r) => (r.id === "e1" ? child("e1", "f", "a", "child") : r));
    const t = titles("g", legacy, gMembers);
    expect(title(t, "w2")).toBe("奶奶");
    expect(title(t, "w3")).toBe("奶奶");
  });

  // 一妻多夫：张梅（族内）三任外来丈夫；赵大是赵一之子，钱小是钱二之女；赵孙是赵大之子，钱孙是钱小之子
  const hMembers = [
    m("gf", "张老爷", "male", "1930-03-01"),
    ext("gm", "王老太", "female"),
    m("mei", "张梅", "female", "1960-04-12"),
    ext("h1", "赵一", "male"),
    ext("h2", "钱二", "male"),
    ext("h3", "孙三", "male"),
    m("c1", "赵大", "male", "1983-03-03"),
    m("c2", "钱小", "female", "1988-08-08"),
    ext("zh", "周某", "male"),
    m("gc", "赵孙", "male", "2010-10-10"),
    m("qs", "钱孙", "male", "2012-01-01"),
  ];
  const hRels = [
    union("u0", "gf", "gm", "spouse", 1),
    child("p1", "gf", "mei", "child", "gm"),
    union("m1", "mei", "h1", "divorced", 1),
    union("m2", "mei", "h2", "spouse", 2),
    union("m3", "mei", "h3", "spouse", 3),
    child("k1", "mei", "c1", "child", "h1"),
    child("k2", "mei", "c2", "child", "h2"),
    union("u3", "c2", "zh", "spouse", 1),
    child("k5", "c1", "gc", "child", null),
    child("k6", "c2", "qs", "child", "zh"),
  ];

  it("一妻多夫（父系）：亲爷爷仍是爷爷，奶奶的其他丈夫为继祖父", () => {
    const t = titles("gc", hRels, hMembers);
    expect(title(t, "mei")).toBe("奶奶");
    expect(title(t, "h1")).toBe("爷爷");
    expect(title(t, "h2")).toBe("继祖父");
    expect(tags(t, "h2")).toEqual([]);
    expect(title(t, "h3")).toBe("继祖父");
  });

  it("一妻多夫（母系）：外婆的其他丈夫为继外祖父，生外公仍是外公", () => {
    const t = titles("qs", hRels, hMembers);
    expect(title(t, "mei")).toBe("外婆");
    expect(title(t, "h2")).toBe("外公");
    expect(title(t, "h3")).toBe("继外祖父");
    expect(title(t, "h1")).toMatch(/继外祖父$/);
  });
});

describe("婚序标签按基准人自己的婚序", () => {
  it("族内妻子看第二任丈夫标「二婚」；只结过一次婚的丈夫看她不带婚序标签", () => {
    const mems = [m("mei", "张梅", "female", "1960-04-12"), ext("h1", "赵一", "male"), ext("h2", "钱二", "male")];
    const rels = [
      union("m1", "mei", "h1", "divorced", 1),
      union("m2", "mei", "h2", "spouse", 2),
    ];
    expect(tags(calcAllTitles("mei", mems, rels), "h1")).toEqual(["一婚"]);
    expect(tags(calcAllTitles("mei", mems, rels), "h2")).toEqual(["二婚"]);
    expect(tags(calcAllTitles("h2", mems, rels), "mei")).toEqual([]);
  });
});
