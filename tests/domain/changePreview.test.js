import { describe, it, expect } from "vitest";
import { buildPreviewHtml, describeGraphChanges, escapeHtml } from "../../src/domain/changePreview";
import { RelationType } from "../../src/config/relationTypes";

const m = (id, name, gender = "male") => ({ id, name, gender });
const r = (id, memberId, relatedId, relationType, attrs = {}) => ({ id, memberId, relatedId, relationType, attrs });

describe("describeGraphChanges", () => {
  const members = [m("f", "张父"), m("me", "张子")];
  const rels = [r("e1", "f", "me", RelationType.CHILD)];

  it("无变化时返回空清单", () => {
    expect(
      describeGraphChanges({ beforeMembers: members, beforeRels: rels, afterMembers: members, afterRels: rels }),
    ).toEqual([]);
  });

  it("新增成员与新增关系分别列出", () => {
    const afterMembers = [...members, m("n1", "新母", "female")];
    const afterRels = [...rels, r("e2", "n1", "me", RelationType.CHILD)];
    const lines = describeGraphChanges({
      beforeMembers: members,
      beforeRels: rels,
      afterMembers,
      afterRels,
    });
    expect(lines[0]).toBe("新增成员【新母】");
    expect(lines[1]).toMatch(/^新增关系：/);
    expect(lines[1]).toContain("张子");
    expect(lines).toHaveLength(2);
  });

  it("关系属性被修改（如补记另一方）时列为修改关系", () => {
    const afterRels = [r("e1", "f", "me", RelationType.CHILD, { otherParentId: "n1" })];
    const lines = describeGraphChanges({
      beforeMembers: members,
      beforeRels: rels,
      afterMembers: members,
      afterRels,
    });
    expect(lines).toEqual([expect.stringMatching(/^修改关系：/)]);
  });

  it("删除的成员与关系按试跑前的名字描述", () => {
    const lines = describeGraphChanges({
      beforeMembers: members,
      beforeRels: rels,
      afterMembers: [members[0]],
      afterRels: [],
    });
    expect(lines).toContain("删除成员【张子】");
    expect(lines.some((l) => l.startsWith("删除关系：") && l.includes("张子"))).toBe(true);
  });

  it("不修改入参", () => {
    const before = JSON.stringify([members, rels]);
    describeGraphChanges({
      beforeMembers: members,
      beforeRels: rels,
      afterMembers: [...members, m("n", "新")],
      afterRels: rels,
    });
    expect(JSON.stringify([members, rels])).toBe(before);
  });
});

describe("buildPreviewHtml", () => {
  it("变更列表逐行列出；风险提示在下方", () => {
    const html = buildPreviewHtml(["新增成员【甲】", "新增关系：x"], ["未填写出生日期"]);
    expect(html.startsWith("将执行以下变更：")).toBe(true);
    expect(html).toContain("· 新增成员【甲】");
    expect(html.indexOf("未填写出生日期")).toBeGreaterThan(html.indexOf("新增关系"));
  });

  it("无警告时不输出警告段落", () => {
    expect(buildPreviewHtml(["新增成员【甲】"])).not.toContain("⚠");
  });

  it("名字里的 HTML 会被转义，不能注入标签", () => {
    const html = buildPreviewHtml(["新增成员【<img src=x onerror=alert(1)>】"]);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("escapeHtml 转义五类特殊字符", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
    expect(escapeHtml(null)).toBe("");
  });
});
