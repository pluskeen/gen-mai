import { relationSentence } from "../utils/relationLabels";

/**
 * 对比提交前后的成员与关系，生成人可读的变更清单（用于「确认添加」前的预览）。
 * 只做比较，不修改入参。
 */
export function describeGraphChanges({ beforeMembers = [], beforeRels = [], afterMembers = [], afterRels = [] }) {
  const lines = [];
  const beforeMemberMap = new Map(beforeMembers.map((m) => [m.id, m]));
  const afterMemberMap = new Map(afterMembers.map((m) => [m.id, m]));

  for (const m of afterMembers) {
    if (!beforeMemberMap.has(m.id)) lines.push(`新增成员【${m.name || "未命名"}】`);
  }
  for (const m of beforeMembers) {
    if (!afterMemberMap.has(m.id)) lines.push(`删除成员【${m.name || "未命名"}】`);
  }

  const beforeRelMap = new Map(beforeRels.map((r) => [r.id, r]));
  const afterRelIds = new Set(afterRels.map((r) => r.id));

  for (const r of afterRels) {
    const prev = beforeRelMap.get(r.id);
    if (!prev) {
      lines.push(`新增关系：${relationSentence(afterMemberMap, r)}`);
    } else if (JSON.stringify(prev) !== JSON.stringify(r)) {
      lines.push(`修改关系：${relationSentence(afterMemberMap, r)}`);
    }
  }
  for (const r of beforeRels) {
    if (!afterRelIds.has(r.id)) lines.push(`删除关系：${relationSentence(beforeMemberMap, r)}`);
  }

  return lines;
}

const ESCAPE_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);
}

/** 预览弹框的 HTML：变更列表在上，风险提示在下（转义后拼接，避免注入） */
export function buildPreviewHtml(changeLines, warnings = []) {
  const body = changeLines.map((l) => `· ${escapeHtml(l)}`).join("<br>");
  const warn = warnings
    .map((w) => `<span style="color:#b45309">⚠ ${escapeHtml(w)}</span>`)
    .join("<br>");
  const head = `将执行以下变更：<br>${body}`;
  return warn ? `${head}<br><br>${warn}` : head;
}
