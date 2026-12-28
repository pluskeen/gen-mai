import { describe, expect, it } from "vitest";
import {
  buildExportFileName,
  sanitizeFileNamePart,
} from "../../src/utils/exportFileName.js";

const AT = new Date(2026, 11, 28, 14, 30, 12);

describe("sanitizeFileNamePart", () => {
  it("非法字符替换为下划线并合并", () => {
    expect(sanitizeFileNamePart('魏/氏:"谱"')).toBe("魏_氏_谱_");
  });

  it("空值回落为未命名", () => {
    expect(sanitizeFileNamePart("")).toBe("未命名");
    expect(sanitizeFileNamePart(null)).toBe("未命名");
  });

  it("超长截断并加省略号", () => {
    const out = sanitizeFileNamePart("一二三四五六七八九十一二三四五六七八九十一二三");
    expect(out.length).toBe(21);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("buildExportFileName", () => {
  it("单页导出不带页码", () => {
    expect(buildExportFileName("魏氏家谱", "海报", "png", AT)).toBe(
      "魏氏家谱_海报_20261228_143012.png",
    );
  });

  it("分页导出带补零页码", () => {
    expect(buildExportFileName("魏氏家谱", "世系图", "png", AT, { page: 2, pages: 12 })).toBe(
      "魏氏家谱_世系图_p02_20261228_143012.png",
    );
  });

  it("页码位数跟随总页数", () => {
    expect(buildExportFileName("魏氏家谱", "世系图", "png", AT, { page: 7, pages: 120 })).toBe(
      "魏氏家谱_世系图_p007_20261228_143012.png",
    );
  });

  it("缺总页数时补到两位", () => {
    expect(buildExportFileName("魏氏家谱", "世系图", "png", AT, { page: 3 })).toBe(
      "魏氏家谱_世系图_p03_20261228_143012.png",
    );
  });

  it("页码非法时按单页处理", () => {
    expect(buildExportFileName("魏氏家谱", "世系图", "png", AT, { page: 0 })).toBe(
      "魏氏家谱_世系图_20261228_143012.png",
    );
  });
});
