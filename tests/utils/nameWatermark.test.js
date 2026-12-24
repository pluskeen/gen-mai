import { describe, expect, it } from "vitest";
import {
  detectNameScript,
  toEnglishDisplayName,
  toNameWatermarkGlyph,
} from "../../src/utils/nameWatermark.js";

describe("detectNameScript", () => {
  it("区分纯中文与纯英文", () => {
    expect(detectNameScript("魏曼玲")).toBe("zh");
    expect(detectNameScript("Carson")).toBe("en");
    expect(detectNameScript("Mary Ann")).toBe("en");
  });
});

describe("toEnglishDisplayName", () => {
  it("英文按词首字母大写，中文保持原文", () => {
    expect(toEnglishDisplayName("carson")).toBe("Carson");
    expect(toEnglishDisplayName("CARSON LEE")).toBe("Carson Lee");
    expect(toEnglishDisplayName("mary-ann")).toBe("Mary-Ann");
    expect(toEnglishDisplayName("魏曼玲")).toBe("魏曼玲");
  });
});

describe("toNameWatermarkGlyph", () => {
  it("中文取姓氏首字，英文取末词首字母", () => {
    expect(toNameWatermarkGlyph("魏曼玲")).toBe("魏");
    expect(toNameWatermarkGlyph("华佳瑶")).toBe("华");
    expect(toNameWatermarkGlyph("Carson")).toBe("C");
    expect(toNameWatermarkGlyph("Mary Ann")).toBe("A");
  });

  it("空名不生成底纹", () => {
    expect(toNameWatermarkGlyph("")).toBe("");
    expect(toNameWatermarkGlyph(null)).toBe("");
  });
});
