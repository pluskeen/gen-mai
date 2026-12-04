/** 姓名相关：N1 空 / N2 过短 / N3 重名 */

export function checkNameRules(ctx, members) {
  const { pushIssue, memberName } = ctx;
  const normalizedNameMap = new Map();

  for (const m of members) {
    const name = String(m.name ?? "").trim();
    const normalized = name.toLowerCase();

    if (!name) {
      pushIssue({
        code: "N1",
        severity: "error",
        category: "name",
        memberId: m.id,
        message: "成员姓名为空",
        detail: "空姓名会影响成员定位、检索和导出展示。",
        suggestion: "请在成员编辑面板中补充真实姓名。",
      });
    } else if (name.length < 2) {
      pushIssue({
        code: "N2",
        severity: "warning",
        category: "name",
        memberId: m.id,
        message: `姓名过短（${name}）`,
        detail: "过短姓名会降低搜索准确率，容易误判重名。",
        suggestion: "建议补全姓名，必要时加上辈分字。",
      });
    }

    if (!normalizedNameMap.has(normalized)) normalizedNameMap.set(normalized, []);
    normalizedNameMap.get(normalized).push(m);
  }

  for (const [normalized, dupMembers] of normalizedNameMap) {
    if (!normalized || dupMembers.length <= 1) continue;
    const dupNames = dupMembers.map((m) => memberName(m.id)).join("、");
    for (const m of dupMembers) {
      pushIssue({
        code: "N3",
        severity: "warning",
        category: "name",
        memberId: m.id,
        message: `疑似重名（${memberName(m.id)}）`,
        detail: `同名成员：${dupNames}`,
        suggestion: "可在姓名中补充字辈、排行或备注进行区分。",
      });
    }
  }
}
