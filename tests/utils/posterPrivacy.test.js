import { describe, expect, it } from "vitest";
import { shouldShowSensitiveTags, stripSensitiveTags } from "../../src/utils/posterPrivacy.js";

/** 极简 DOM 替身：节点带 class 与子节点，支持 querySelectorAll / querySelector / remove */
function node(cls, children = []) {
  const n = {
    cls,
    children,
    parent: null,
    removed: false,
    remove() {
      this.removed = true;
      if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    },
    matches(sel) {
      return !n.removed && n.cls.split(" ").includes(sel.slice(1));
    },
    all() {
      return this.children.flatMap((c) => [c, ...c.all()]);
    },
    querySelectorAll(sel) {
      return this.all().filter((c) => c.matches(sel));
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] ?? null;
    },
  };
  children.forEach((c) => (c.parent = n));
  return n;
}

describe("stripSensitiveTags", () => {
  it("剔除敏感标签，保留普通标签与标签行", () => {
    const normal = node("ft-tag");
    const sensitive = node("ft-tag ft-tag-sensitive");
    const row = node("ft-kinship-tags", [normal, sensitive]);
    const root = node("root", [row]);
    stripSensitiveTags(root);
    expect(sensitive.removed).toBe(true);
    expect(normal.removed).toBe(false);
    expect(row.removed).toBe(false);
  });

  it("标签行只剩敏感标签时整行移除", () => {
    const sensitive = node("ft-tag ft-tag-sensitive");
    const row = node("ft-kinship-tags", [sensitive]);
    const root = node("root", [row]);
    stripSensitiveTags(root);
    expect(row.removed).toBe(true);
  });

  it("没有标签时不报错", () => {
    expect(() => stripSensitiveTags(node("root"))).not.toThrow();
  });
});

describe("shouldShowSensitiveTags（分享页）", () => {
  it("隐藏「出身」时不展示，其余情况展示", () => {
    expect(shouldShowSensitiveTags(["phones", "birthStatus"])).toBe(false);
    expect(shouldShowSensitiveTags(["phones"])).toBe(true);
    expect(shouldShowSensitiveTags([])).toBe(true);
    expect(shouldShowSensitiveTags(undefined)).toBe(true);
  });
});
