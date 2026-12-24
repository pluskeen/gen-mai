/**
 * 卡片谱系水印：纯中文取姓氏首字，纯英文取姓氏或名字的首字母。
 * 中英混排时按先出现的文字体系取一字，保证仍有底纹。
 */

function isCjkChar(ch) {
  const cp = ch.codePointAt(0);
  return (
    (cp >= 0x3400 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x3134f)
  );
}

function isLatinChar(ch) {
  return /[A-Za-z]/.test(ch);
}

/** @returns {"zh" | "en"} */
export function detectNameScript(name) {
  const text = String(name || "").trim();
  let hasCjk = false;
  let hasLatin = false;
  for (const ch of text) {
    if (isCjkChar(ch)) hasCjk = true;
    else if (isLatinChar(ch)) hasLatin = true;
  }
  if (hasLatin && !hasCjk) return "en";
  return "zh";
}

/** 英文主名按词首字母大写展示；中文与空名保持原文 */
export function toEnglishDisplayName(name) {
  const text = String(name || "").trim();
  if (!text || detectNameScript(text) !== "en") return text;
  return text.replace(/[A-Za-z]+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
}

/** 右下角水印用的单字 / 首字母；空名返回空串 */
export function toNameWatermarkGlyph(name) {
  const text = String(name || "").trim();
  if (!text) return "";
  if (detectNameScript(text) === "en") {
    const parts = text.split(/\s+/).filter(Boolean);
    const token = parts[parts.length - 1] || text;
    const letter = [...token].find(isLatinChar);
    return letter ? letter.toUpperCase() : "";
  }
  return [...text].find(isCjkChar) || [...text][0] || "";
}
