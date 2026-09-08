import { describe, expect, it } from "vitest";
import { findMemberByIssue } from "../../src/composables/useIssueNavigation.js";

function makeTreeStore(members) {
  return {
    members,
    memberMap: new Map(members.map((m) => [m.id, m])),
  };
}

describe("findMemberByIssue", () => {
  it("issue 为空时返回 null", () => {
    expect(findMemberByIssue(null, makeTreeStore([]))).toBeNull();
  });

  it("issue.memberId 为空时返回 null", () => {
    expect(findMemberByIssue({}, makeTreeStore([]))).toBeNull();
  });

  it("能通过 memberMap 精确匹配 id 命中成员", () => {
    const treeStore = makeTreeStore([{ id: 1, name: "甲" }]);
    expect(findMemberByIssue({ memberId: 1 }, treeStore)).toEqual({ id: 1, name: "甲" });
  });

  it("memberMap 未命中时，按字符串兜底匹配（id 类型不一致场景）", () => {
    const treeStore = makeTreeStore([{ id: "1", name: "甲" }]);
    expect(findMemberByIssue({ memberId: 1 }, treeStore)).toEqual({ id: "1", name: "甲" });
  });

  it("找不到对应成员时返回 null", () => {
    const treeStore = makeTreeStore([{ id: 1, name: "甲" }]);
    expect(findMemberByIssue({ memberId: 999 }, treeStore)).toBeNull();
  });
});
