/**
 * 公历 / 农历转换与展示（对内存储仍用公历 YYYY-MM-DD）。
 */
import { Lunar, LunarMonth, LunarYear, Solar } from "lunar-javascript";

/** 家谱常含古代人物，农历年覆盖范围放宽 */
export const LUNAR_YEAR_MIN = 1;
export const LUNAR_YEAR_MAX = 2100;

const MONTH_CN = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"];

export function parseSolarYmd(str) {
  if (!str || typeof str !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

export function monthLabel(month) {
  const abs = Math.abs(month);
  if (abs < 1 || abs > 12) return String(month);
  return `${month < 0 ? "闰" : ""}${MONTH_CN[abs - 1]}月`;
}

/** 公历 YYYY-MM-DD → 农历部件；失败返回 null */
export function solarToLunarParts(solarYmd) {
  const p = parseSolarYmd(solarYmd);
  if (!p) return null;
  try {
    const lunar = Solar.fromYmd(p.y, p.m, p.d).getLunar();
    const month = lunar.getMonth();
    return {
      year: lunar.getYear(),
      month,
      day: lunar.getDay(),
      monthLabel: monthLabel(month),
      dayLabel: lunar.getDayInChinese(),
      yearGanZhi: lunar.getYearInGanZhi(),
      yearShengXiao: lunar.getYearShengXiao(),
      text: `${lunar.getYearInGanZhi()}年${monthLabel(month)}${lunar.getDayInChinese()}`,
      shortText: `${monthLabel(month)}${lunar.getDayInChinese()}`,
    };
  } catch {
    return null;
  }
}

/** 农历年月日（闰月 month 为负）→ 公历 YYYY-MM-DD */
export function lunarPartsToSolarYmd(year, month, day) {
  try {
    return Lunar.fromYmd(year, month, day).getSolar().toYmd();
  } catch {
    return null;
  }
}

/**
 * 展示：1920-03-15（农历庚申年二月廿五）
 * lunarText：录入时保留的农历原文兜底（无公历或换算失败时仍可展示）
 */
export function formatDateWithLunar(
  solarYmd,
  { compact = false, lunarText = "" } = {},
) {
  const rawLunar = typeof lunarText === "string" ? lunarText.trim() : "";
  if (!solarYmd) return rawLunar ? `农历${rawLunar}` : "";
  if (rawLunar) {
    const label = rawLunar.startsWith("农历") ? rawLunar : `农历${rawLunar}`;
    return `${solarYmd}（${label}）`;
  }
  const lunar = solarToLunarParts(solarYmd);
  if (!lunar) return String(solarYmd);
  return compact
    ? `${solarYmd}（农历${lunar.shortText}）`
    : `${solarYmd}（农历${lunar.text}）`;
}

export function formatLunarOnly(solarYmd, lunarText = "") {
  const rawLunar = typeof lunarText === "string" ? lunarText.trim() : "";
  if (rawLunar) return rawLunar.startsWith("农历") ? rawLunar : `农历${rawLunar}`;
  const lunar = solarToLunarParts(solarYmd);
  return lunar ? `农历${lunar.text}` : "";
}

/** 由公历推农历原文；失败返回空串 */
export function solarToLunarText(solarYmd) {
  return solarToLunarParts(solarYmd)?.text ?? "";
}

const LUNAR_ORIGIN_PREFIX = /^(?:农历)?\s*/;

/** 去掉「农历」前缀后的原文；用于只有农历原文、没有公历的兜底展示 */
export function lunarRawText(value) {
  const raw = String(value ?? "").trim();
  return raw ? raw.replace(LUNAR_ORIGIN_PREFIX, "").trim() : "";
}

/**
 * 把成员生卒年折成单行（只用于开启「生卒年」的世系图导出）。
 * - 有公历日期时取公历年份，不印月日；
 * - 无公历即有农历原文时保留农历整段原文（不反推公历年份，也不截成年份）；
 * - 只有 isDeceased 时卒年记「卒」。
 * @param {{ birthDate?: string, deathDate?: string, birthDateLunar?: string, deathDateLunar?: string, isDeceased?: boolean }} member
 * @returns {string}
 */
export function formatLifeSpanYears(member) {
  if (!member) return "";
  const birth = String(member.birthDate ?? "").slice(0, 4) || lunarRawText(member.birthDateLunar);
  const death = String(member.deathDate ?? "").slice(0, 4)
    || lunarRawText(member.deathDateLunar)
    || (member.isDeceased ? "卒" : "");
  if (birth && death) return `${birth}–${death}`;
  if (birth) return `生 ${birth}`;
  return death || "";
}

export function getLunarMonthOptions(year) {
  try {
    return LunarYear.fromYear(year)
      .getMonthsInYear()
      .map((lm) => {
        const month = lm.getMonth();
        return {
          value: month,
          label: monthLabel(month),
          dayCount: lm.getDayCount(),
        };
      });
  } catch {
    return [];
  }
}

export function getLunarDayCount(year, month) {
  try {
    return LunarMonth.fromYm(year, month).getDayCount();
  } catch {
    return 30;
  }
}

export function getLunarDayOptions(year, month) {
  const count = getLunarDayCount(year, month);
  const days = [];
  for (let d = 1; d <= count; d++) {
    let label = `${d}`;
    try {
      label = Lunar.fromYmd(year, month, d).getDayInChinese();
    } catch {
      /* keep numeric */
    }
    days.push({ value: d, label });
  }
  return days;
}
