import { describe, expect, it } from "vitest";
import {
  formatDateWithLunar,
  getLunarMonthOptions,
  lunarPartsToSolarYmd,
  solarToLunarParts,
} from "../../src/utils/lunarDate.js";

describe("lunarDate", () => {
  it("公历转农历并回转一致", () => {
    const solar = "2023-04-20";
    const parts = solarToLunarParts(solar);
    expect(parts).toMatchObject({ year: 2023, month: 3, day: 1 });
    expect(parts.shortText).toContain("月初一");
    expect(lunarPartsToSolarYmd(parts.year, parts.month, parts.day)).toBe(solar);
  });

  it("支持闰月转换", () => {
    const solar = lunarPartsToSolarYmd(2023, -2, 1);
    expect(solar).toBe("2023-03-22");
    const parts = solarToLunarParts(solar);
    expect(parts.month).toBe(-2);
    expect(parts.monthLabel).toContain("闰");
  });

  it("formatDateWithLunar 含公历与农历", () => {
    const text = formatDateWithLunar("2023-04-20");
    expect(text).toContain("2023-04-20");
    expect(text).toContain("农历");
    expect(text).toContain("初一");
  });

  it("formatDateWithLunar 优先使用农历原文兜底", () => {
    const text = formatDateWithLunar("2023-04-20", { lunarText: "癸卯年闰二月初一" });
    expect(text).toContain("2023-04-20");
    expect(text).toContain("癸卯年闰二月初一");
    expect(formatDateWithLunar("", { lunarText: "腊月十六" })).toBe("农历腊月十六");
  });

  it("闰年月份选项包含闰月", () => {
    const months = getLunarMonthOptions(2023);
    expect(months.some((m) => m.value === -2)).toBe(true);
    expect(months.some((m) => m.value === 2)).toBe(true);
  });
});
