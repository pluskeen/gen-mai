import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import FamilyTreeCard from "../../src/components/FamilyTreeCard.vue";

const card = {
  id: "c",
  name: "张乙",
  gender: "male",
  fill: "#fff",
  stroke: "#ccc",
  accent: "#333",
  avatarFill: "#ddd",
  nameFill: "#000",
};
const entry = {
  title: "弟弟",
  tags: [
    { text: "同父异母", sensitive: false },
    { text: "二婚", sensitive: false },
    { text: "非婚生", sensitive: true },
  ],
};

async function render(props) {
  const app = createSSRApp({ render: () => h(FamilyTreeCard, { card, kinshipEntry: entry, ...props }) });
  return renderToString(app);
}

describe("卡片称谓标签", () => {
  it("默认不展示非婚生等敏感标签，只展示普通标签", async () => {
    const html = await render({});
    expect(html).toContain("同父异母");
    expect(html).toContain("二婚");
    expect(html).not.toContain("非婚生");
  });

  it("编辑页开启后展示敏感标签，并带 ft-tag-sensitive 标记供导出时剔除", async () => {
    const html = await render({ showSensitiveTags: true });
    expect(html).toContain("非婚生");
    expect(html.match(/ft-tag-sensitive/g)).toHaveLength(1);
  });

  it("没有任何可见标签时不渲染标签行", async () => {
    const html = await render({ kinshipEntry: { title: "哥哥", tags: [{ text: "非婚生", sensitive: true }] } });
    expect(html).not.toContain("ft-kinship-tags");
  });

  it("精简模式不展示称谓与标签", async () => {
    const html = await render({ chrome: "minimal", showSensitiveTags: true });
    expect(html).not.toContain("弟弟");
    expect(html).not.toContain("同父异母");
  });

  it("姓名区用姓氏首字做底纹，主名保持原文", async () => {
    const html = await render({});
    expect(html).toContain("ft-name-mark");
    expect(html).toContain("张乙");
    expect(html).toContain(">张</span>");
    expect(html).not.toContain("張乙");
  });

  it("英文主名按首字母大写展示", async () => {
    const html = await render({ card: { ...card, name: "CARSON LEE" } });
    expect(html).toContain("Carson Lee");
    expect(html).toContain(">L</span>");
    expect(html).not.toContain("CARSON LEE");
  });

  it("本人卡不再渲染流光环，只保留静态朱砂描边", async () => {
    const html = await render({ card: { ...card, isCurrent: true } });
    expect(html).toContain("is-current");
    // 光环曾用 conic-gradient + mask-composite 画在 ::before 上并做无限旋转，
    // 已移除；样式表里不应再出现这两个关键签名。
    const style = readFileSync(
      new URL("../../src/components/FamilyTreeCard.vue", import.meta.url),
      "utf8",
    );
    expect(style).not.toContain("ft-current-spin");
    expect(style).not.toContain("ft-glow-angle");
    expect(style).not.toContain("mask-composite");
  });

  it("头像不可原生拖拽，避免拖出拖影 / 抢走画布平移", async () => {
    const html = await render({ card: { ...card, avatar: "/a.png" } });
    expect(html).toContain('class="ft-avatar-img"');
    expect(html).toContain('draggable="false"');

    const style = readFileSync(
      new URL("../../src/components/FamilyTreeCard.vue", import.meta.url),
      "utf8",
    );
    expect(style).toContain("-webkit-user-drag: none");
    expect(style).toContain("-webkit-touch-callout: none");
  });

  it("头像默认不渲染放大预览层，点击后才出现", async () => {
    const html = await render({ card: { ...card, avatar: "/a.png" } });
    expect(html).not.toContain("ft-zoom-img");
  });

  it("已故标挂在头像内，右下角留给姓名水印", async () => {
    const html = await render({ card: { ...card, isDeceased: true, deathDate: "2020-01-01" } });
    const avatarChunk = html.slice(html.indexOf("ft-avatar"), html.indexOf("ft-card-body"));
    expect(avatarChunk).toContain("ft-badge-deceased");
    expect(avatarChunk).toContain(">故<");
    expect(html).toContain("ft-name-mark");
    expect(html).toContain("卒：");
  });

  it("本人印挂在头像内；婚次仍在卡片顶栏，精简模式隐藏婚次但保留本人印与故标", async () => {
    const current = await render({
      card: { ...card, isCurrent: true, isDeceased: true, spouseBadge: "一婚·离" },
    });
    const avatarChunk = current.slice(current.indexOf("ft-avatar"), current.indexOf("ft-card-body"));
    expect(avatarChunk).toContain("ft-seal");
    expect(avatarChunk).toContain(">本<");
    expect(avatarChunk).toContain("ft-badge-deceased");
    expect(current).toContain("ft-badge-marriage");
    expect(current).toContain("一婚·离");

    const minimal = await render({
      card: { ...card, isCurrent: true, isDeceased: true, spouseBadge: "一婚·离" },
      chrome: "minimal",
    });
    expect(minimal).toContain("ft-seal");
    expect(minimal).toContain("ft-badge-deceased");
    expect(minimal).not.toContain("ft-badge-marriage");
    expect(minimal).not.toContain("一婚·离");
  });
});
