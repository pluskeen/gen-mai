import { describe, expect, it } from "vitest";
import {
  shouldShowSensitiveTags,
  stripPersonalView,
  stripSensitiveTags,
} from "../../src/utils/posterPrivacy.js";

/** 极简 DOM 替身：节点带 class / 属性 / 子节点，支持 querySelectorAll / querySelector / remove */
function node(cls, children = [], attrs = {}) {
  const n = {
    cls,
    attrs,
    tag: attrs.tag ?? "div",
    children,
    parent: null,
    removed: false,
    classes: new Set(cls.split(" ").filter(Boolean)),
    styleProps: {},
  };
  Object.defineProperty(n, "parentElement", { get: () => n.parent });
  Object.defineProperty(n, "classList", {
    get: () => ({
      remove(...names) {
        names.forEach((name) => n.classes.delete(name));
        n.cls = [...n.classes].join(" ");
      },
      add(...names) {
        names.forEach((name) => n.classes.add(name));
        n.cls = [...n.classes].join(" ");
      },
      contains: (name) => n.classes.has(name),
    }),
  });
  n.remove = () => {
    n.removed = true;
    if (n.parent) n.parent.children = n.parent.children.filter((c) => c !== n);
  };
  n.getAttribute = (name) => n.attrs[name] ?? null;
  n.style = {
    backgroundImage: "",
    setProperty(name, value) {
      n.styleProps[name] = value;
    },
  };
  n.matches = (sel) =>
    !n.removed &&
    (sel.includes(".")
      ? sel
          .split(".")
          .filter(Boolean)
          .every((cls) => n.classes.has(cls))
      : n.tag === sel);
  n.all = () => n.children.flatMap((c) => [c, ...c.all()]);
  n.all = () => n.children.flatMap((c) => [c, ...c.all()]);
  n.querySelectorAll = (sel) => n.all().filter((c) => c.matches(sel));
  n.querySelector = (sel) => n.querySelectorAll(sel)[0] ?? null;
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

describe("stripPersonalView（海报不导本人标记与称谓）", () => {
  /** 拼一张本人卡：带「本人」称谓行、本印、朱砂描边变量 */
  function currentCard({ strokeNeutral = "#b8b0a2" } = {}) {
    const kinship = node("ft-card-kinship");
    const seal = node("ft-seal");
    const card = node(
      "ft-card male is-current has-kinship",
      [kinship, seal],
      { "data-stroke-neutral": strokeNeutral },
    );
    return { card, kinship, seal };
  }

  it("移除称谓行与本人印", () => {
    const { card, kinship, seal } = currentCard();
    stripPersonalView(node("root", [card]));
    expect(kinship.removed).toBe(true);
    expect(seal.removed).toBe(true);
  });

  it("去掉 is-current / has-kinship，卡片回到统一排版", () => {
    const { card } = currentCard();
    stripPersonalView(node("root", [card]));
    expect(card.classes.has("is-current")).toBe(false);
    expect(card.classes.has("has-kinship")).toBe(false);
    expect(card.classes.has("male")).toBe(true);
  });

  it("本人卡描边交还中性色，避免导出留朱砂边", () => {
    const { card } = currentCard({ strokeNeutral: "#b8b0a2" });
    stripPersonalView(node("root", [card]));
    expect(card.styleProps["--card-stroke"]).toBe("#b8b0a2");
  });

  it("不做流光环替身处理：本人卡已无 conic 环（改动移除光环后同步删除）", () => {
    const ring = node("___html2canvas___pseudoelement_before", [], {
      tag: "html2canvaspseudoelement",
    });
    const face = node("ft-card-face", [ring]);
    const card = node("ft-card male is-current", [face], {
      "data-stroke-neutral": "#b8b0a2",
    });
    stripPersonalView(node("root", [card]));
    // 卡面替身不再被主动移除，导出层只处理贴纸类元素
    expect(ring.removed).toBe(false);
  });

  it("本人卡的头像柔光换回性别色，与其它卡统一", () => {
    const glow = node("___html2canvas___pseudoelement_before", [], {
      tag: "html2canvaspseudoelement",
    });
    const avatar = node("ft-avatar", [glow]);
    const card = node("ft-card female is-current", [avatar], {
      "data-stroke-neutral": "#b8b0a2",
    });
    stripPersonalView(node("root", [card]));
    expect(glow.removed).toBe(false);
    expect(glow.style.backgroundImage).toContain("rgba(154, 90, 98, 0.36)");
  });

  it("普通卡的头像柔光不被改写", () => {
    const glow = node("___html2canvas___pseudoelement_before", [], {
      tag: "html2canvaspseudoelement",
    });
    const avatar = node("ft-avatar", [glow]);
    const card = node("ft-card female", [avatar]);
    stripPersonalView(node("root", [card]));
    expect(glow.style.backgroundImage).toBe("");
  });

  it("普通卡的描边与档位不受影响", () => {
    const kinship = node("ft-card-kinship");
    const card = node("ft-card female has-kinship", [kinship]);
    stripPersonalView(node("root", [card]));
    expect(kinship.removed).toBe(true);
    expect(card.styleProps["--card-stroke"]).toBeUndefined();
    expect(card.classes.has("female")).toBe(true);
    expect(card.classes.has("has-kinship")).toBe(false);
  });

  it("没有卡片时不报错", () => {
    expect(() => stripPersonalView(node("root"))).not.toThrow();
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
