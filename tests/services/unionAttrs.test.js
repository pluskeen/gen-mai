import { describe, expect, it } from "vitest";
import { RelationType } from "../../src/config/relationTypes.js";
import {
  listUnionRelations,
  marriageOrdinalText,
  nextUnionOrder,
  normalizeUnionData,
  withUnionDefaults,
} from "../../src/domain/unionAttrs.js";

const rel = (id, memberId, relatedId, relationType, attrs) => ({
  id, memberId, relatedId, relationType, ...(attrs ? { attrs } : {}),
});
const byId = (rels) => new Map(rels.map((r) => [r.id, r]));

describe("unionAttrs", () => {
  describe("normalizeUnionData", () => {
    it("按数组顺序补婚序", () => {
      const rels = [
        rel(11, 1, 2, RelationType.DIVORCED),
        rel(12, 1, 3, RelationType.SPOUSE),
      ];

      const { relationships, changed } = normalizeUnionData(rels);
      const m = byId(relationships);

      expect(changed).toBe(true);
      expect(m.get(12).relationType).toBe(RelationType.SPOUSE);
      expect(m.get(11).attrs).toEqual({ orderBy: { 1: 1, 2: 1 } });
      expect(m.get(12).attrs).toEqual({ orderBy: { 1: 2, 3: 1 } });
    });

    it("保留已有婚序，只为缺失方续号", () => {
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE, { orderBy: { 1: 2 } }),
        rel(12, 1, 3, RelationType.SPOUSE),
      ];

      const m = byId(normalizeUnionData(rels).relationships);
      expect(m.get(11).attrs).toEqual({ orderBy: { 1: 2, 2: 1 } });
      expect(m.get(12).attrs.orderBy["1"]).toBe(3);
    });

    it("清除已废弃的名分（kind）与出身标注（legitimacy），保留离婚日期", () => {
      const rels = [
        rel(11, 1, 2, RelationType.DIVORCED, {
          orderBy: { 1: 1, 2: 1 }, kind: "principal", divorceDate: "1990-05-01", divorceDateLunar: "庚午年四月初七",
        }),
        rel(13, 1, 4, RelationType.CHILD, { otherParentId: 2, legitimacy: "secondary" }),
      ];

      const { relationships, changed } = normalizeUnionData(rels);
      const m = byId(relationships);
      expect(changed).toBe(true);
      expect(m.get(11).attrs).toEqual({
        orderBy: { 1: 1, 2: 1 }, divorceDate: "1990-05-01", divorceDateLunar: "庚午年四月初七",
      });
      expect(m.get(13).attrs).toEqual({ otherParentId: 2 });
    });

    it("不推断子女的另一方父母：未标注时保持缺省，等待确认", () => {
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE),
        rel(12, 1, 3, RelationType.SPOUSE),
        rel(13, 1, 4, RelationType.CHILD),
      ];

      const m = byId(normalizeUnionData(rels).relationships);
      expect("otherParentId" in m.get(13).attrs).toBe(false);
    });

    it("已明确标注（含 null=不详）的 otherParentId 不被覆盖", () => {
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE),
        rel(13, 1, 4, RelationType.CHILD, { otherParentId: null }),
      ];

      const m = byId(normalizeUnionData(rels).relationships);
      expect(m.get(13).attrs.otherParentId).toBeNull();
    });

    it("幂等：二次归一化无变化且保持原对象引用", () => {
      const rels = [
        rel(11, 1, 2, RelationType.SPOUSE),
        rel(13, 1, 4, RelationType.CHILD),
      ];

      const first = normalizeUnionData(rels).relationships;
      const second = normalizeUnionData(first);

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
        rel(14, 1, 5, RelationType.CHILD),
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

    it("withUnionDefaults 只为结合边补双方婚序", () => {
      const next = withUnionDefaults(rel(11, 1, 2, RelationType.PARTNER), []);
      expect(next.attrs).toEqual({ orderBy: { 1: 1, 2: 1 } });
      const child = rel(12, 1, 3, RelationType.CHILD);
      expect(withUnionDefaults(child, []).attrs).toEqual({});
    });

    it("marriageOrdinalText 用中文数字记婚次", () => {
      expect([1, 2, 3, 10, 12, 20, 21, 99].map(marriageOrdinalText)).toEqual([
        "一婚", "二婚", "三婚", "十婚", "十二婚", "二十婚", "二十一婚", "九十九婚",
      ]);
    });
  });
});
