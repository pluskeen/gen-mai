import { describe, expect, it } from "vitest";
import { SAMPLE_PRESETS } from "../../src/config/sampleData.js";
import { CHILD_TYPES, RelationType, UNION_TYPES } from "../../src/config/relationTypes.js";
import {
  buildSampleData,
  buildSampleFromPreset,
} from "../../src/domain/sampleTree.js";
import { normalizeUnionData, parentChildOf } from "../../src/domain/unionAttrs.js";
import { validateFamilyData } from "../../src/utils/validators/index.js";

const run = (opts, times = 30) =>
  Array.from({ length: times }, (_, i) =>
    buildSampleData(4, 40, { seed: 1000 + i * 97, ...opts }),
  );

describe("buildSampleData（示例族谱生成）", () => {
  it("同一种子可复现姓名与关系拓扑", () => {
    const a = buildSampleData(3, 14, { seed: 202612081 });
    const b = buildSampleData(3, 14, { seed: 202612081 });
    expect(a.members.map((m) => [m.name, m.gender, m.birthDate, m.isSpouseMember])).toEqual(
      b.members.map((m) => [m.name, m.gender, m.birthDate, m.isSpouseMember]),
    );
    expect(
      a.rels.map((r) => [r.relationType, a.members.find((m) => m.id === r.memberId)?.name, a.members.find((m) => m.id === r.relatedId)?.name]),
    ).toEqual(
      b.rels.map((r) => [r.relationType, b.members.find((m) => m.id === r.memberId)?.name, b.members.find((m) => m.id === r.relatedId)?.name]),
    );
  });

  it("成员字段与 store 默认值对齐", () => {
    const { members } = buildSampleData(3, 12, { seed: 11 });
    const styles = new Set();
    for (const m of members) {
      expect(m).toMatchObject({
        birthDateLunar: "",
        deathDateLunar: "",
        phones: [],
        notes: "",
        attrs: {},
      });
      expect(m.avatar).toMatch(/^\/avatars\/presets\/[^/]+\//);
      styles.add(m.avatar.split("/")[3]);
      expect(typeof m.isSpouseMember).toBe("boolean");
      expect(m.birthDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (m.isDeceased) expect(m.deathDate >= m.birthDate).toBe(true);
      else expect(m.deathDate).toBe("");
    }
    // 同一次生成统一画风
    expect(styles.size).toBe(1);
  });

  it("外来配偶不直接连亲子边", () => {
    for (const { members, rels } of run({ includeFolk: true }, 10)) {
      const sm = new Set(members.filter((m) => m.isSpouseMember).map((m) => m.id));
      expect(rels.some((r) => CHILD_TYPES.has(r.relationType) && sm.has(r.memberId))).toBe(false);
    }
  });

  it("族人亲子边都带 attrs.otherParentId（有则指向外来配偶，无则为 null）", () => {
    for (const { members, rels } of run({ includeFolk: true }, 10)) {
      const ids = new Set(members.map((m) => m.id));
      const edges = rels.filter((r) => CHILD_TYPES.has(r.relationType));
      expect(edges.length).toBeGreaterThan(0);
      for (const e of edges) {
        expect(e.attrs && "otherParentId" in e.attrs).toBe(true);
        const o = e.attrs.otherParentId;
        expect(o === null || ids.has(o)).toBe(true);
      }
    }
  });

  it("结合边已补齐 orderBy，且与 normalizeUnionData 幂等", () => {
    const { rels } = buildSampleData(4, 30, { seed: 1039, includeFolk: true });
    const unions = rels.filter((r) => UNION_TYPES.has(r.relationType));
    expect(unions.length).toBeGreaterThan(0);
    for (const r of unions) {
      expect(r.attrs?.orderBy?.[String(r.memberId)]).toEqual(expect.any(Number));
      expect(r.attrs?.orderBy?.[String(r.relatedId)]).toEqual(expect.any(Number));
    }
    const { changed } = normalizeUnionData(rels);
    expect(changed).toBe(false);
  });

  /** 同一人名下第二段及以后的存续婚姻（民间情形「另娶一房」） */
  const extraActiveSpouses = (rels) => {
    const seen = new Set();
    return rels.filter((r) => {
      if (r.relationType !== RelationType.SPOUSE) return false;
      if (!seen.has(r.memberId)) {
        seen.add(r.memberId);
        return false;
      }
      return true;
    });
  };

  it("不开民间情形：没有多段存续婚姻与非婚伴侣；所有关系引用的成员都存在", () => {
    for (const { members, rels } of run({}, 20)) {
      const ids = new Set(members.map((m) => m.id));
      expect(rels.some((r) => r.relationType === RelationType.PARTNER)).toBe(false);
      expect(extraActiveSpouses(rels)).toHaveLength(0);
      expect(rels.every((r) => ids.has(r.memberId) && ids.has(r.relatedId))).toBe(true);
    }
  });

  it("开启民间情形：出现另娶一房与非婚伴侣，不写名分，且其子女的另一方正确指向她", () => {
    let extraWives = 0;
    let partners = 0;
    for (const { rels } of run({ includeFolk: true }, 40)) {
      const folk = [...extraActiveSpouses(rels), ...rels.filter((r) => r.relationType === RelationType.PARTNER)];
      for (const r of folk) {
        if (r.relationType === RelationType.PARTNER) partners++;
        else extraWives++;
        expect(r.attrs?.kind).toBeUndefined();
        const pointed = rels.some((e) => {
          if (!CHILD_TYPES.has(e.relationType)) return false;
          const { parentId } = parentChildOf(e);
          return parentId === r.memberId && e.attrs.otherParentId === r.relatedId;
        });
        const hasKids = rels.some(
          (e) => CHILD_TYPES.has(e.relationType) && e.attrs?.otherParentId === r.relatedId,
        );
        if (hasKids) expect(pointed).toBe(true);
      }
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

  it("各预设通过校验且民间预设含多段/伴侣", () => {
    expect(SAMPLE_PRESETS.map((p) => p.id)).toEqual(["classic", "clan", "folk"]);

    for (const preset of SAMPLE_PRESETS) {
      const { members, rels } = buildSampleFromPreset(preset.id, { folkAllowed: true });
      const { errors, warnings } = validateFamilyData(members, rels, {
        marriagePolicy: preset.includeFolk ? "plural" : "monogamy",
      });
      expect(errors, preset.id).toEqual([]);
      expect(warnings.some((w) => w.code === "W2" || w.code === "W3" || w.code === "W7"), preset.id).toBe(false);
      expect(members.length).toBeGreaterThan(5);

      if (preset.includeFolk) {
        expect(
          rels.some((r) => r.relationType === RelationType.PARTNER) ||
            extraActiveSpouses(rels).length > 0,
        ).toBe(true);
      } else {
        expect(extraActiveSpouses(rels)).toHaveLength(0);
        expect(rels.some((r) => r.relationType === RelationType.PARTNER)).toBe(false);
      }
    }
  });

  it("复杂婚姻示例含共享配偶：同一外来配偶与两位族人结合，并各有子女", () => {
    const { members, rels } = buildSampleFromPreset("folk", { folkAllowed: true });
    const spouseIds = new Set(members.filter((m) => m.isSpouseMember).map((m) => m.id));
    const unionsBySpouse = new Map();
    for (const r of rels) {
      if (!UNION_TYPES.has(r.relationType)) continue;
      for (const id of [r.memberId, r.relatedId]) {
        if (!spouseIds.has(id)) continue;
        unionsBySpouse.set(id, (unionsBySpouse.get(id) ?? 0) + 1);
      }
    }
    const shared = [...unionsBySpouse.entries()].filter(([, n]) => n > 1);
    expect(shared.length).toBeGreaterThan(0);
    const wifeId = shared[0][0];
    const husbands = rels
      .filter((r) => UNION_TYPES.has(r.relationType) && (r.memberId === wifeId || r.relatedId === wifeId))
      .map((r) => (r.memberId === wifeId ? r.relatedId : r.memberId));
    expect(new Set(husbands).size).toBeGreaterThan(1);
    expect(
      rels.some((r) => CHILD_TYPES.has(r.relationType) && r.attrs?.otherParentId === wifeId),
    ).toBe(true);
  });

  it("经典示例不含共享配偶", () => {
    const { members, rels } = buildSampleFromPreset("classic", { folkAllowed: true });
    const spouseIds = new Set(members.filter((m) => m.isSpouseMember).map((m) => m.id));
    const unionsBySpouse = new Map();
    for (const r of rels) {
      if (!UNION_TYPES.has(r.relationType)) continue;
      for (const id of [r.memberId, r.relatedId]) {
        if (!spouseIds.has(id)) continue;
        unionsBySpouse.set(id, (unionsBySpouse.get(id) ?? 0) + 1);
      }
    }
    expect([...unionsBySpouse.values()].every((n) => n <= 1)).toBe(true);
  });

  it("民间预设在一夫一妻族谱上自动关闭 folk", () => {
    const { rels, preset } = buildSampleFromPreset("folk", { folkAllowed: false });
    expect(preset.includeFolk).toBe(true);
    expect(extraActiveSpouses(rels)).toHaveLength(0);
    expect(rels.some((r) => r.relationType === RelationType.PARTNER)).toBe(false);
  });
});
