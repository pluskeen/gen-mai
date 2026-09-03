import { describe, expect, it } from "vitest";
import { calcAllTitles } from "../../src/utils/kinshipCalculatorV3/index.js";
import { getTitle, m, rel } from "./helpers.js";

describe("kinshipCalculatorV3 稳定性", () => {
  it("孤立成员不崩溃且返回 null", () => {
    const members = [m("me", "我", "male"), m("x", "陌生人", "male")];
    expect(getTitle(calcAllTitles("me", members, []), "x")).toBeNull();
  });

  it("单成员家谱只有本人", () => {
    const members = [m("me", "我", "male")];
    expect(getTitle(calcAllTitles("me", members, []), "me")).toBe("本人");
  });

  it("四代深路径不崩溃", () => {
    const members = [
      m("me", "我", "male", "1995-01-01"),
      m("f", "父", "male", "1970-01-01"),
      m("gf", "爷", "male", "1945-01-01"),
      m("ggf", "曾祖", "male", "1920-01-01"),
      m("s", "儿", "male", "2020-01-01"),
    ];
    const rels = [
      rel("r1", "me", "f", "father"),
      rel("r2", "f", "gf", "father"),
      rel("r3", "gf", "ggf", "father"),
      rel("r4", "me", "s", "son"),
    ];
    const result = calcAllTitles("s", members, rels);
    expect(() => result.get("ggf")).not.toThrow();
    expect(result.get("ggf")?.finalResult).toBeTruthy();
  });
});
