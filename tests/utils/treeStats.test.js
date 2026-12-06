import { describe, expect, it } from "vitest";
import { computeTreeStats } from "../../src/utils/treeStats.js";

const m = (id, name, gender) => ({ id, name, gender });
const r = (id, memberId, relatedId, relationType, attrs = {}) => ({ id, memberId, relatedId, relationType, attrs });

describe("computeTreeStats", () => {
  it("空族谱返回空对象", () => {
    expect(computeTreeStats([], [])).toEqual({});
  });

  it("婚姻对数含离异；一人多段婚姻按对计；非婚伴侣不算婚姻、单独统计", () => {
    const members = [
      m("f", "张父", "male"),
      m("w1", "王氏", "female"),
      m("w2", "李氏", "female"),
      m("p", "赵姑", "female"),
      m("c", "张子", "male"),
    ];
    const rels = [
      r(1, "f", "w1", "divorced"),
      r(2, "f", "w2", "spouse"),
      r(3, "f", "p", "partner"),
      r(4, "f", "c", "son"),
    ];
    const s = computeTreeStats(members, rels);
    expect(s.couples).toBe(2);
    expect(s.activeMarriages).toBe(1);
    expect(s.divorcedMarriages).toBe(1);
    expect(s.partners).toBe(1);
    expect(s.marriageDetail).toBe("存续 1 · 离异 1 · 非婚伴侣 1");
  });

  it("同一对人的重复边只算一对（互为镜像或旧数据 remarried）", () => {
    const members = [m("a", "甲", "male"), m("b", "乙", "female")];
    const s = computeTreeStats(members, [r(1, "a", "b", "spouse"), r(2, "b", "a", "remarried")]);
    expect(s.couples).toBe(1);
    expect(s.activeMarriages).toBe(1);
  });

  it("代数、性别、姓氏与平均子女口径不变", () => {
    const members = [m("g", "李祖", "male"), m("f", "李父", "male"), m("c1", "李甲", "male"), m("c2", "王乙", "female")];
    const rels = [r(1, "g", "f", "son"), r(2, "f", "c1", "son"), r(3, "f", "c2", "daughter")];
    const s = computeTreeStats(members, rels);
    expect(s.generations).toBe(3);
    expect(s.male).toBe(3);
    expect(s.female).toBe(1);
    expect(s.surnames).toBe(2);
    expect(s.avgChildren).toBe("1.5");
  });
});
