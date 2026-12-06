/**
 * 校验上下文：集中 pushIssue / memberName，供各规则模块复用。
 */

/**
 * @typedef {'error'|'warning'} IssueSeverity
 * @typedef {'name'|'relationship'|'date'|'cycle'} IssueCategory
 * @typedef {{
 *   id: string,
 *   code: string,
 *   severity: IssueSeverity,
 *   category: IssueCategory,
 *   memberId: string|number|null,
 *   relatedMemberId?: string|number|null,
 *   relationId?: string|number|null,
 *   memberName: string,
 *   message: string,
 *   detail?: string,
 *   suggestion?: string,
 * }} Issue
 */

/**
 * @param {object[]} members
 * @param {{ marriagePolicy?: string }} [options] 族谱级校验选项
 */
export function createValidationContext(members, options = {}) {
  const errors = [];
  const warnings = [];
  const memberMap = new Map(members.map((m) => [m.id, m]));

  function issueId(parts) {
    return parts.map((p) => String(p ?? "")).join("|");
  }

  function memberName(id) {
    return memberMap.get(id)?.name ?? id ?? "未知";
  }

  function pushIssue({
    code,
    severity,
    category,
    memberId = null,
    relatedMemberId = null,
    relationId = null,
    message,
    detail,
    suggestion,
  }) {
    const issue = {
      id: issueId([code, memberId, relatedMemberId, relationId, message]),
      code,
      severity,
      category,
      memberId,
      relatedMemberId,
      relationId,
      memberName: memberName(memberId),
      message,
      detail,
      suggestion,
    };
    if (severity === "error") errors.push(issue);
    else warnings.push(issue);
  }

  return { errors, warnings, memberMap, memberName, pushIssue, options };
}
