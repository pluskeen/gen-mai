import { describe, expect, it } from "vitest";
import { computeCompactPositions } from "../../src/diagram/layouts/compactTree";

describe("computeCompactPositions", () => {
  it("单子女祖先应对准该子女（含子女自身已居中偏移的情况）", () => {
    // A → B → (C, D)；B 为居中对准 C/D，A 只有 B 一个孩子，必须跟着 B 的中心走
    const childrenOf = new Map([
      ["A", ["B"]],
      ["B", ["C", "D"]],
      ["C", []],
      ["D", []],
    ]);
    const size = { A: 100, B: 100, C: 200, D: 200 };
    const pos = computeCompactPositions({
      roots: ["A"],
      childrenOf,
      getMainSize: (id) => size[id],
      siblingGap: 40,
    });

    const center = (id) => pos.get(id) + size[id] / 2;
    expect(center("A")).toBeCloseTo(center("B"), 5);
    expect(center("B")).toBeCloseTo((center("C") + center("D")) / 2, 5);
  });

  it("多子女父节点仍居中于首尾子女跨度", () => {
    const childrenOf = new Map([
      ["P", ["L", "R"]],
      ["L", []],
      ["R", []],
    ]);
    const size = { P: 80, L: 100, R: 100 };
    const pos = computeCompactPositions({
      roots: ["P"],
      childrenOf,
      getMainSize: (id) => size[id],
      siblingGap: 20,
    });
    const center = (id) => pos.get(id) + size[id] / 2;
    expect(center("P")).toBeCloseTo((center("L") + center("R")) / 2, 5);
  });
});
