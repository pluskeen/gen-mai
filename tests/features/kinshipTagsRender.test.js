import { describe, expect, it } from "vitest";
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
});
