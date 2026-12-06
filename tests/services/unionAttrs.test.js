import { describe, expect, it } from "vitest";
import { MarriageKind, RelationType } from "../../src/config/relationTypes.js";
import {
  listUnionRelations,
  nextUnionOrder,
  normalizeUnionData,
  withUnionDefaults,
} from "../../src/domain/unionAttrs.js";

const male = (id, extra = {}) => ({ id, name: `m${id}`, gender: "male", ...extra });
const female = (id, extra = {}) => ({ id, name: `f${id}`, gender: "female", ...extra });
const rel = (id, memberId, relatedId, relationType, attrs) => ({
  id, memberId, relatedId, relationType, ...(attrs ? { attrs } : {}),
});
const byId = (rels) => new Map(rels.map((r) => [r.id, r]));

describe("unionAttrs", () => {
  describe("normalizeUnionData", () => {
    it("remarried 合并为 spouse，按数组顺序补婚序，名分按本族一方婚序推断", () => {
      const members = [male(1), female(2, { isSpouseMember: true }), female(3, { isSpouseMember: true })];
      const rels = [
        rel(11, 1, 2, RelationType.DIVORCED),
        rel(12, 1, 3, RelationType.REMARRIED),
      ];

      const { relationships, changed } = normalizeUnionData(members, rels);
      const m = byId(relationships);

      expect(changed).toBe(true);
      expect(m.get(12).relationType).toBe(RelationType.SPOUSE);
      expect(m.get(11).attrs.orderBy).toEqual({ 1: 1, 2: 1 });
      expect(m.get(12).attrs.orderBy).toEqual({ 1: 2, 3: 1 });
      expect(m.get(11).attrs.kind).toBe(MarriageKind.PRINCIPAL);
      expect(m.get(12).attrs.kind).toBe(MarriageKind.SUCCESSOR);
    });

    it("外来配偶在前（memberId）时，名分仍以本族一方婚序为准", () => {
      const members = [male(1), female(2, { isSpouseMember: true }), female(3, { isSpouseMember: true })];
      const rels = [
        rel(11, 2, 1, RelationType.DIVORCED),
        rel(12, 3, 1, RelationType.SPOUSE),
      ];

      const m = byId(normalizeUnionData(members, rels).relationships);
      expect(m.get(12).attrs.kind).toBe(MarriageKind.SUCCESSOR);
    });

    it("保留已有婚序与名分，只为缺失方续号", () => {
      const members = [male(1), female(2, { isSpouseMember: true }), female(3, { isSpouseMember: true })];
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE, { orderBy: { 1: 2 }, kind: MarriageKind.CONCUBINE }),
        rel(12, 1, 3, RelationType.SPOUSE),
      ];

      const m = byId(normalizeUnionData(members, rels).relationships);
      expect(m.get(11).attrs).toEqual({ orderBy: { 1: 2, 2: 1 }, kind: MarriageKind.CONCUBINE });
      expect(m.get(12).attrs.orderBy["1"]).toBe(3);
    });

    it("按外来配偶 biologicalChildIds 认领补 otherParentId，多妻各归各", () => {
      const members = [
        male(1),
        female(2, { isSpouseMember: true, biologicalChildIds: [4] }),
        female(3, { isSpouseMember: true, biologicalChildIds: [5] }),
        male(4), female(5),
      ];
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE),
        rel(12, 1, 3, RelationType.SPOUSE),
        rel(13, 1, 4, RelationType.SON),
        rel(14, 1, 5, RelationType.DAUGHTER),
      ];

      const m = byId(normalizeUnionData(members, rels).relationships);
      expect(m.get(13).attrs.otherParentId).toBe(2);
      expect(m.get(14).attrs.otherParentId).toBe(3);
    });

    it("旧默认规则：无人认领时归属唯一存续外来配偶", () => {
      const members = [
        male(1),
        female(2, { isSpouseMember: true, biologicalChildIds: [] }),
        female(3, { isSpouseMember: true, biologicalChildIds: [] }),
        male(4),
      ];
      const rels = [
        rel(11, 1, 2, RelationType.DIVORCED),
        rel(12, 1, 3, RelationType.SPOUSE),
        rel(13, 1, 4, RelationType.SON),
      ];

      const m = byId(normalizeUnionData(members, rels).relationships);
      expect(m.get(13).attrs.otherParentId).toBe(3);
    });

    it("双方都有亲子边时互相记为另一方", () => {
      const members = [male(1), female(2), male(3)];
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE),
        rel(12, 1, 3, RelationType.SON),
        rel(13, 3, 2, RelationType.MOTHER),
      ];

      const m = byId(normalizeUnionData(members, rels).relationships);
      expect(m.get(12).attrs.otherParentId).toBe(2);
      expect(m.get(13).attrs.otherParentId).toBe(1);
    });

    it("无法推断（两段存续婚姻且都未认领）时保持缺省，等待确认", () => {
      const members = [
        male(1),
        female(2, { isSpouseMember: true }),
        female(3, { isSpouseMember: true }),
        male(4),
      ];
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE),
        rel(12, 1, 3, RelationType.SPOUSE),
        rel(13, 1, 4, RelationType.SON),
      ];

      const m = byId(normalizeUnionData(members, rels).relationships);
      expect("otherParentId" in m.get(13).attrs).toBe(false);
    });

    it("已明确标注（含 null=不详）的 otherParentId 不被覆盖", () => {
      const members = [male(1), female(2, { isSpouseMember: true }), male(4)];
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE),
        rel(13, 1, 4, RelationType.SON, { otherParentId: null }),
      ];

      const m = byId(normalizeUnionData(members, rels).relationships);
      expect(m.get(13).attrs.otherParentId).toBeNull();
    });

    it("幂等：二次归一化无变化且保持原对象引用", () => {
      const members = [male(1), female(2, { isSpouseMember: true }), male(4)];
      const rels = [
        rel(11, 1, 2, RelationType.REMARRIED),
        rel(13, 1, 4, RelationType.SON),
      ];

      const first = normalizeUnionData(members, rels).relationships;
      const second = normalizeUnionData(members, first);

      expect(second.changed).toBe(false);
      second.relationships.forEach((r, i) => expect(r).toBe(first[i]));
    });
  });

  describe("婚序工具", () => {
    it("listUnionRelations 按本人视角婚序排序，缺婚序的排在后面", () => {
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE),
        rel(12, 1, 3, RelationType.DIVORCED, { orderBy: { 1: 2 } }),
        rel(13, 1, 4, RelationType.SPOUSE, { orderBy: { 1: 1 } }),
        rel(14, 1, 5, RelationType.SON),
      ];
      expect(listUnionRelations(1, rels).map((r) => r.id)).toEqual([13, 12, 11]);
    });

    it("nextUnionOrder 取已有最大婚序与结合边数的较大值 + 1", () => {
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE, { orderBy: { 1: 3 } }),
        rel(12, 1, 3, RelationType.PARTNER),
      ];
      expect(nextUnionOrder(1, rels)).toBe(4);
      expect(nextUnionOrder(9, rels)).toBe(1);
    });

    it("withUnionDefaults 伴侣边只补婚序不补名分", () => {
      const members = new Map([[1, male(1)], [2, female(2, { isSpouseMember: true })]]);
      const next = withUnionDefaults(rel(11, 1, 2, RelationType.PARTNER), [], members);
      expect(next.attrs).toEqual({ orderBy: { 1: 1, 2: 1 } });
    });
  });
});
