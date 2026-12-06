import { describe, expect, it } from "vitest";
import { buildSampleData } from "../../src/domain/sampleTree.js";
import { normalizeUnionData, parentChildOf } from "../../src/domain/unionAttrs.js";
import { PARENT_FIRST_TYPES, RelationType } from "../../src/config/relationTypes.js";

const run = (opts, times = 30) =>
  Array.from({ length: times }, () => buildSampleData(4, 40, opts));

describe("buildSampleData（示例族谱生成）", () => {
  it("不再写 biologicalChildIds；外来配偶不直接连亲子边", () => {
    for (const { members, rels } of run({ includeFolk: true }, 10)) {
      const sm = new Set(members.filter(m => m.isSpouseMember).map(m => m.id));
      expect(members.some(m => m.biologicalChildIds?.length)).toBe(false);
      expect(rels.some(r => PARENT_FIRST_TYPES.has(r.relationType) && sm.has(r.memberId))).toBe(false);
    }
  });

  it("族人亲子边都带 attrs.otherParentId（有则指向外来配偶，无则为 null）", () => {
    for (const { members, rels } of run({ includeFolk: true }, 10)) {
      const ids = new Set(members.map(m => m.id));
      const edges = rels.filter(r => PARENT_FIRST_TYPES.has(r.relationType));
      expect(edges.length).toBeGreaterThan(0);
      for (const e of edges) {
        expect(e.attrs && "otherParentId" in e.attrs).toBe(true);
        const o = e.attrs.otherParentId;
        expect(o === null || ids.has(o)).toBe(true);
      }
    }
  });

  it("不开民间情形：没有侧室与非婚伴侣；所有关系引用的成员都存在", () => {
    for (const { members, rels } of run({}, 20)) {
      const ids = new Set(members.map(m => m.id));
      expect(rels.some(r => r.relationType === RelationType.PARTNER)).toBe(false);
      expect(rels.some(r => r.attrs?.kind === "concubine")).toBe(false);
      expect(rels.every(r => ids.has(r.memberId) && ids.has(r.relatedId))).toBe(true);
    }
  });

  it("开启民间情形：出现侧室与非婚伴侣，且其子女的另一方正确指向她", () => {
    let concubines = 0;
    let partners = 0;
    for (const { members, rels } of run({ includeFolk: true }, 40)) {
      for (const r of rels) {
        const isFolk = r.attrs?.kind === "concubine" || r.relationType === RelationType.PARTNER;
        if (!isFolk) continue;
        if (r.relationType === RelationType.PARTNER) partners++; else concubines++;
        // 该父亲与此外来女子至少应有一个孩子指向她
        const pointed = rels.some(e => {
          if (!PARENT_FIRST_TYPES.has(e.relationType)) return false;
          const { parentId } = parentChildOf(e);
          return parentId === r.memberId && e.attrs.otherParentId === r.relatedId;
        });
        // 末代没有后代时可无子女，故仅在她有孩子时校验
        const hasKids = rels.some(e => PARENT_FIRST_TYPES.has(e.relationType) && e.attrs?.otherParentId === r.relatedId);
        if (hasKids) expect(pointed).toBe(true);
      }
      // 归一化不会改写已显式给出的 otherParentId
      const { relationships } = normalizeUnionData(members, rels);
      rels.forEach((r, i) => {
        if (PARENT_FIRST_TYPES.has(r.relationType)) {
          expect(relationships[i].attrs.otherParentId).toBe(r.attrs.otherParentId);
        }
      });
    }
    expect(concubines).toBeGreaterThan(0);
    expect(partners).toBeGreaterThan(0);
  });
});
