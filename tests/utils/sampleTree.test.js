import { describe, expect, it } from "vitest";
import { buildSampleData } from "../../src/domain/sampleTree.js";
import { normalizeUnionData, parentChildOf } from "../../src/domain/unionAttrs.js";
import { CHILD_TYPES, RelationType } from "../../src/config/relationTypes.js";

const run = (opts, times = 30) =>
  Array.from({ length: times }, () => buildSampleData(4, 40, opts));

describe("buildSampleData（示例族谱生成）", () => {
  it("外来配偶不直接连亲子边", () => {
    for (const { members, rels } of run({ includeFolk: true }, 10)) {
      const sm = new Set(members.filter(m => m.isSpouseMember).map(m => m.id));
      expect(rels.some(r => CHILD_TYPES.has(r.relationType) && sm.has(r.memberId))).toBe(false);
    }
  });

  it("族人亲子边都带 attrs.otherParentId（有则指向外来配偶，无则为 null）", () => {
    for (const { members, rels } of run({ includeFolk: true }, 10)) {
      const ids = new Set(members.map(m => m.id));
      const edges = rels.filter(r => CHILD_TYPES.has(r.relationType));
      expect(edges.length).toBeGreaterThan(0);
      for (const e of edges) {
        expect(e.attrs && "otherParentId" in e.attrs).toBe(true);
        const o = e.attrs.otherParentId;
        expect(o === null || ids.has(o)).toBe(true);
      }
    }
  });

  /** 同一人名下第二段及以后的存续婚姻（民间情形「另娶一房」） */
  const extraActiveSpouses = (rels) => {
    const seen = new Set();
    return rels.filter(r => {
      if (r.relationType !== RelationType.SPOUSE) return false;
      if (!seen.has(r.memberId)) { seen.add(r.memberId); return false; }
      return true;
    });
  };

  it("不开民间情形：没有多段存续婚姻与非婚伴侣；所有关系引用的成员都存在", () => {
    for (const { members, rels } of run({}, 20)) {
      const ids = new Set(members.map(m => m.id));
      expect(rels.some(r => r.relationType === RelationType.PARTNER)).toBe(false);
      expect(extraActiveSpouses(rels)).toHaveLength(0);
      expect(rels.every(r => ids.has(r.memberId) && ids.has(r.relatedId))).toBe(true);
    }
  });

  it("开启民间情形：出现另娶一房与非婚伴侣，不写名分，且其子女的另一方正确指向她", () => {
    let extraWives = 0;
    let partners = 0;
    for (const { rels } of run({ includeFolk: true }, 40)) {
      const folk = [...extraActiveSpouses(rels), ...rels.filter(r => r.relationType === RelationType.PARTNER)];
      for (const r of folk) {
        if (r.relationType === RelationType.PARTNER) partners++; else extraWives++;
        expect(r.attrs?.kind).toBeUndefined();
        // 该父亲与此外来女子至少应有一个孩子指向她
        const pointed = rels.some(e => {
          if (!CHILD_TYPES.has(e.relationType)) return false;
          const { parentId } = parentChildOf(e);
          return parentId === r.memberId && e.attrs.otherParentId === r.relatedId;
        });
        // 末代没有后代时可无子女，故仅在她有孩子时校验
        const hasKids = rels.some(e => CHILD_TYPES.has(e.relationType) && e.attrs?.otherParentId === r.relatedId);
        if (hasKids) expect(pointed).toBe(true);
      }
      // 归一化不会改写已显式给出的 otherParentId
      const { relationships } = normalizeUnionData(rels);
      rels.forEach((r, i) => {
        if (CHILD_TYPES.has(r.relationType)) {
          expect(relationships[i].attrs.otherParentId).toBe(r.attrs.otherParentId);
        }
      });
    }
    expect(extraWives).toBeGreaterThan(0);
    expect(partners).toBeGreaterThan(0);
  });
});
