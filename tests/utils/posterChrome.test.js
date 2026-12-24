import { describe, expect, it } from "vitest";
import {
  buildPosterTitle,
  formatPosterEditDate,
  measurePosterChrome,
  posterUnscaledSize,
} from "../../src/utils/posterChrome.js";

describe("buildPosterTitle", () => {
  it("空名回落为族谱 · 世系图", () => {
    expect(buildPosterTitle("")).toBe("族谱 · 世系图");
    expect(buildPosterTitle("   ")).toBe("族谱 · 世系图");
  });

  it("普通谱名补上世系图题签", () => {
    expect(buildPosterTitle("魏氏家谱")).toBe("魏氏家谱 · 世系图");
  });

  it("已含世系图时不重复拼接", () => {
    expect(buildPosterTitle("魏氏世系图")).toBe("魏氏世系图");
  });
});

describe("formatPosterEditDate", () => {
  it("编修日期用年月日，不带时分秒", () => {
    expect(formatPosterEditDate(new Date(2026, 11, 24, 16, 34, 0))).toBe("2026年12月24日");
  });
});

describe("measurePosterChrome", () => {
  it("成品画布比族谱截图多出左右边距与页眉页脚", () => {
    const size = posterUnscaledSize(800, 600);
    const chrome = measurePosterChrome();
    expect(size.width).toBeGreaterThan(800);
    expect(size.height).toBeGreaterThan(600);
    expect(size.width - 800).toBe(chrome.sidePad * 2);
    expect(size.height - 600).toBe(chrome.headerHeight + chrome.footerHeight);
  });
});
