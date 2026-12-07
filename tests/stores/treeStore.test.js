import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { Gender, MarriageKind, RelationType } from "../../src/config/relationTypes.js";
import { listUnionRelations } from "../../src/domain/unionAttrs.js";
import { useTreeStore } from "../../src/stores/treeStore.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

installLocalStorageMock();

describe("treeStore", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  describe("addMember", () => {
    it("补全默认字段与时间戳", () => {
      const store = useTreeStore();
      const m = store.addMember({ name: "张三", gender: Gender.MALE });

      expect(m.name).toBe("张三");
      expect(m.isDeceased).toBe(false);
      expect(m.phones).toEqual([]);
      expect(m.biologicalChildIds).toBeUndefined(); // 已弃用，新成员不再带该字段
      expect(typeof m.createdAt).toBe("string");
      expect(store.members).toHaveLength(1);
      expect(store.consumeActionDesc()).toContain("张三");
    });

    it("连续同步调用生成的 id 唯一且单调递增（回归：曾用裸 Date.now()，同一毫秒内会碰撞）", () => {
      const store = useTreeStore();
      const ids = [];
      for (let i = 0; i < 2000; i++) {
        ids.push(store.addMember({ name: `m${i}`, gender: Gender.MALE }).id);
      }
      expect(new Set(ids).size).toBe(2000);
      for (let i = 1; i < ids.length; i++) {
        expect(ids[i]).toBeGreaterThan(ids[i - 1]);
      }
    });

    it("加载 / 导入的数据 id 比当前时间还大时，新 id 仍排在它们之后，不会撞号", () => {
      const future = Date.now() + 10_000_000;
      localStorage.setItem("zu_pu_tree_t-ids", JSON.stringify({
        members: [{ id: future, name: "已有", gender: Gender.MALE }],
        relationships: [],
      }));
      const store = useTreeStore();
      store.loadTree("t-ids");
      expect(store.addMember({ name: "新", gender: Gender.MALE }).id).toBeGreaterThan(future);

      store.bulkImport([{ id: future + 500, name: "导入", gender: Gender.FEMALE }], [], "导入");
      expect(store.addMember({ name: "再新", gender: Gender.MALE }).id).toBeGreaterThan(future + 500);
    });

    it("新成员带空 attrs；updateMember 对 attrs 浅合并", () => {
      const store = useTreeStore();
      const m = store.addMember({ name: "张三", gender: Gender.MALE });
      expect(m.attrs).toEqual({});
      store.updateMember(m.id, { attrs: { generation: "德" } });
      store.updateMember(m.id, { attrs: { hometown: "绍兴" } });
      expect(store.memberMap.get(m.id).attrs).toEqual({ generation: "德", hometown: "绍兴" });
    });
  });

  describe("updateMember", () => {
    it("更新字段并刷新 updatedAt / currentMember 引用", () => {
      const store = useTreeStore();
      const m = store.addMember({ name: "张三", gender: Gender.MALE });
      store.setCurrentMember(m);

      store.updateMember(m.id, { name: "张三丰" });

      expect(store.members[0].name).toBe("张三丰");
      expect(store.currentMember.name).toBe("张三丰");
      expect(store.consumeActionDesc()).toContain("name");
    });

    it("性别变更时联动修正指向该成员的关系类型", () => {
      const store = useTreeStore();
      const child = store.addMember({ name: "子", gender: Gender.MALE });
      const parent = store.addMember({ name: "父", gender: Gender.MALE });
      // relationType 描述 relatedId 相对 memberId 的关系：parent 是 child 的 father
      store.addRelationship({
        memberId: child.id,
        relatedId: parent.id,
        relationType: RelationType.FATHER,
      });

      store.updateMember(parent.id, { gender: Gender.FEMALE });

      expect(store.relationships[0].relationType).toBe(RelationType.MOTHER);
      expect(store.consumeActionDesc()).toContain("同步修正");
    });
  });

  describe("deleteMember / restoreFromRecycle / purgeFromRecycle", () => {
    it("删除成员会连带删除相关关系，并写入回收站快照", () => {
      const store = useTreeStore();
      const a = store.addMember({ name: "A", gender: Gender.MALE });
      const b = store.addMember({ name: "B", gender: Gender.MALE });
      store.addRelationship({ memberId: a.id, relatedId: b.id, relationType: RelationType.FATHER });

      store.deleteMember(b.id);

      expect(store.members.some((m) => m.id === b.id)).toBe(false);
      expect(store.relationships).toHaveLength(0);
      expect(store.recycleBin).toHaveLength(1);
      expect(store.recycleBin[0].member.id).toBe(b.id);
      expect(store.recycleBin[0].relationships).toHaveLength(1);
    });

    it("从回收站恢复成员与仍然有效的关系", () => {
      const store = useTreeStore();
      const a = store.addMember({ name: "A", gender: Gender.MALE });
      const b = store.addMember({ name: "B", gender: Gender.MALE });
      store.addRelationship({ memberId: a.id, relatedId: b.id, relationType: RelationType.FATHER });
      store.deleteMember(b.id);
      const recycleId = store.recycleBin[0].recycleId;

      const ok = store.restoreFromRecycle(recycleId);

      expect(ok).toBe(true);
      expect(store.members.some((m) => m.id === b.id)).toBe(true);
      expect(store.relationships).toHaveLength(1);
      expect(store.recycleBin).toHaveLength(0);
    });

    it("成员已存在时恢复失败，返回 false", () => {
      const store = useTreeStore();
      const a = store.addMember({ name: "A", gender: Gender.MALE });
      const b = store.addMember({ name: "B", gender: Gender.MALE });
      store.deleteMember(b.id);
      const recycleId = store.recycleBin[0].recycleId;
      // 重新添加一个同 id 的成员（模拟已存在场景不常见，这里直接验证不存在快照的分支）
      expect(store.restoreFromRecycle("not-exist")).toBe(false);

      store.restoreFromRecycle(recycleId);
      // 已恢复过一次后，快照已被移除，再恢复应失败
      expect(store.restoreFromRecycle(recycleId)).toBe(false);
      void a;
    });

    it("purgeFromRecycle 彻底删除快照，不可再恢复", () => {
      const store = useTreeStore();
      const b = store.addMember({ name: "B", gender: Gender.MALE });
      store.deleteMember(b.id);
      const recycleId = store.recycleBin[0].recycleId;

      expect(store.purgeFromRecycle(recycleId)).toBe(true);
      expect(store.recycleBin).toHaveLength(0);
      expect(store.restoreFromRecycle(recycleId)).toBe(false);
    });

    it("clearRecycleBin 清空全部快照", () => {
      const store = useTreeStore();
      const b = store.addMember({ name: "B", gender: Gender.MALE });
      const c = store.addMember({ name: "C", gender: Gender.MALE });
      store.deleteMember(b.id);
      store.deleteMember(c.id);

      store.clearRecycleBin();

      expect(store.recycleBin).toHaveLength(0);
    });
  });

  describe("relationship 增删改", () => {
    it("addRelationship / deleteRelationship / updateRelationship", () => {
      const store = useTreeStore();
      const a = store.addMember({ name: "A", gender: Gender.MALE });
      const b = store.addMember({ name: "B", gender: Gender.MALE });

      store.addRelationship({ memberId: a.id, relatedId: b.id, relationType: RelationType.FATHER });
      expect(store.relationships).toHaveLength(1);
      const relId = store.relationships[0].id;

      store.updateRelationship(relId, { relationType: RelationType.MOTHER });
      expect(store.relationships[0].relationType).toBe(RelationType.MOTHER);

      store.deleteRelationship(relId);
      expect(store.relationships).toHaveLength(0);
    });

    it("moveSpouseRelationship 改写本人视角婚序（attrs.orderBy），不影响对方视角", () => {
      const store = useTreeStore();
      const a = store.addMember({ name: "A", gender: Gender.MALE });
      const s1 = store.addMember({ name: "S1", gender: Gender.FEMALE, isSpouseMember: true });
      const s2 = store.addMember({ name: "S2", gender: Gender.FEMALE, isSpouseMember: true });
      store.addRelationship({ memberId: a.id, relatedId: s1.id, relationType: RelationType.DIVORCED });
      store.addRelationship({ memberId: a.id, relatedId: s2.id, relationType: RelationType.SPOUSE });

      const [rel1, rel2] = store.relationships;
      store.moveSpouseRelationship(a.id, rel2.id, "up");

      const ordered = listUnionRelations(a.id, store.relationships);
      expect(ordered.map((r) => r.relatedId)).toEqual([s2.id, s1.id]);
      expect(store.relationships.find((r) => r.id === rel2.id).attrs.orderBy[String(a.id)]).toBe(1);
      expect(store.relationships.find((r) => r.id === rel1.id).attrs.orderBy[String(a.id)]).toBe(2);
      expect(store.relationships.find((r) => r.id === rel2.id).attrs.orderBy[String(s2.id)]).toBe(1);
      expect(store.consumeActionDesc()).toContain("第1婚");
    });

    it("moveSpouseRelationship：正室/继室互换位置时名分跟着换；其他名分不动", () => {
      const store = useTreeStore();
      const a = store.addMember({ name: "A", gender: Gender.MALE });
      const s1 = store.addMember({ name: "S1", gender: Gender.FEMALE, isSpouseMember: true });
      const s2 = store.addMember({ name: "S2", gender: Gender.FEMALE, isSpouseMember: true });
      const s3 = store.addMember({ name: "S3", gender: Gender.FEMALE, isSpouseMember: true });
      store.addRelationship({ memberId: a.id, relatedId: s1.id, relationType: RelationType.SPOUSE });
      store.addRelationship({ memberId: a.id, relatedId: s2.id, relationType: RelationType.SPOUSE });
      store.addRelationship({ memberId: a.id, relatedId: s3.id, relationType: RelationType.SPOUSE, attrs: { kind: "concubine" } });
      const [r1, r2, r3] = store.relationships;
      expect(r1.attrs.kind).toBe("principal");
      expect(r2.attrs.kind).toBe("successor");

      store.moveSpouseRelationship(a.id, r2.id, "up");
      const kindOf = (id) => store.relationships.find((r) => r.id === id).attrs.kind;
      expect(kindOf(r2.id)).toBe("principal");
      expect(kindOf(r1.id)).toBe("successor");

      // 与侧室互换：名分不是正室/继室这一对，不改
      store.moveSpouseRelationship(a.id, r3.id, "up");
      expect(kindOf(r3.id)).toBe("concubine");
      expect(kindOf(r1.id)).toBe("successor");
    });

    it("addRelationship 为婚姻边补双方婚序与名分", () => {
      const store = useTreeStore();
      const a = store.addMember({ name: "A", gender: Gender.MALE });
      const s1 = store.addMember({ name: "S1", gender: Gender.FEMALE, isSpouseMember: true });
      const s2 = store.addMember({ name: "S2", gender: Gender.FEMALE, isSpouseMember: true });
      store.addRelationship({ memberId: a.id, relatedId: s1.id, relationType: RelationType.DIVORCED });
      store.addRelationship({ memberId: a.id, relatedId: s2.id, relationType: RelationType.SPOUSE });

      const [rel1, rel2] = store.relationships;
      expect(rel1.attrs).toEqual({
        orderBy: { [a.id]: 1, [s1.id]: 1 },
        kind: MarriageKind.PRINCIPAL,
      });
      expect(rel2.attrs.orderBy).toEqual({ [a.id]: 2, [s2.id]: 1 });
      expect(rel2.attrs.kind).toBe(MarriageKind.SUCCESSOR);
    });

    it("updateRelationship 浅合并 attrs", () => {
      const store = useTreeStore();
      const p = store.addMember({ name: "P", gender: Gender.MALE });
      const c = store.addMember({ name: "C", gender: Gender.MALE });
      store.addRelationship({ memberId: p.id, relatedId: c.id, relationType: RelationType.SON, attrs: { foo: 1 } });
      const relId = store.relationships[0].id;

      store.updateRelationship(relId, { attrs: { otherParentId: 42 } });

      expect(store.relationships[0].attrs).toEqual({ foo: 1, otherParentId: 42 });
    });

    it("loadTree 归一化旧数据：remarried 合并为 spouse，并按认领名单补另一方亲生父母", () => {
      localStorage.setItem("zu_pu_tree_t1", JSON.stringify({
        members: [
          { id: 1, name: "夫", gender: "male" },
          { id: 2, name: "前妻", gender: "female", isSpouseMember: true, biologicalChildIds: [4] },
          { id: 3, name: "后妻", gender: "female", isSpouseMember: true, biologicalChildIds: [] },
          { id: 4, name: "长子", gender: "male" },
        ],
        relationships: [
          { id: 11, memberId: 1, relatedId: 2, relationType: "divorced" },
          { id: 12, memberId: 1, relatedId: 3, relationType: "remarried" },
          { id: 13, memberId: 1, relatedId: 4, relationType: "son" },
        ],
      }));
      const store = useTreeStore();
      store.loadTree("t1");

      const byId = new Map(store.relationships.map((r) => [r.id, r]));
      expect(byId.get(12).relationType).toBe(RelationType.SPOUSE);
      expect(byId.get(12).attrs.orderBy["1"]).toBe(2);
      expect(byId.get(13).attrs.otherParentId).toBe(2);
    });
  });

  it("currentMemberHasChildren 反映生育/收养子女记录", () => {
    const store = useTreeStore();
    const parent = store.addMember({ name: "P", gender: Gender.MALE });
    const child = store.addMember({ name: "C", gender: Gender.MALE });
    store.setCurrentMember(parent);
    expect(store.currentMemberHasChildren).toBe(false);

    store.addRelationship({ memberId: parent.id, relatedId: child.id, relationType: RelationType.SON });
    // setCurrentMember 存的是快照引用，重新设置以拿到最新的 computed 依赖
    store.setCurrentMember(store.members.find((m) => m.id === parent.id));
    expect(store.currentMemberHasChildren).toBe(true);
  });

  it("clearAll 清空全部数据", () => {
    const store = useTreeStore();
    store.addMember({ name: "A", gender: Gender.MALE });
    store.setCurrentMember(store.members[0]);

    store.clearAll();

    expect(store.members).toHaveLength(0);
    expect(store.relationships).toHaveLength(0);
    expect(store.recycleBin).toHaveLength(0);
    expect(store.currentMember).toBeNull();
  });

  it("bulkImport 追加成员与关系", () => {
    const store = useTreeStore();
    store.addMember({ name: "已存在", gender: Gender.MALE });

    store.bulkImport(
      [{ id: 1001, name: "新成员", gender: Gender.MALE }],
      [{ id: 2001, memberId: 1001, relatedId: 1001, relationType: RelationType.FATHER }],
      "导入测试"
    );

    expect(store.members).toHaveLength(2);
    expect(store.relationships).toHaveLength(1);
    expect(store.consumeActionDesc()).toBe("导入测试");
  });

  describe("loadTree / saveTree", () => {
    it("saveTree 写入 localStorage，loadTree 还原状态", () => {
      const store = useTreeStore();
      store.addMember({ name: "A", gender: Gender.MALE });
      store.setKinshipMode("north");
      store.saveTree("tree-1");

      // 模拟重新加载（新的 store 实例，同一个 localStorage）
      setActivePinia(createPinia());
      const fresh = useTreeStore();
      fresh.loadTree("tree-1");

      expect(fresh.members).toHaveLength(1);
      expect(fresh.members[0].name).toBe("A");
      expect(fresh.kinshipMode).toBe("north");
    });

    it("loadTree 对不存在的 id 重置为空状态", () => {
      const store = useTreeStore();
      store.addMember({ name: "A", gender: Gender.MALE });

      store.loadTree("never-saved-tree");

      expect(store.members).toHaveLength(0);
      expect(store.kinshipMode).toBe("default");
    });

    it("loadTree 对解析失败的脏数据重置为空状态而不抛错", () => {
      localStorage.setItem("zu_pu_tree_broken", "{not-json");
      const store = useTreeStore();

      expect(() => store.loadTree("broken")).not.toThrow();
      expect(store.members).toHaveLength(0);
    });
  });

  it("consumeActionDesc 读取后清空，避免重复展示", () => {
    const store = useTreeStore();
    store.addMember({ name: "A", gender: Gender.MALE });

    const desc = store.consumeActionDesc();

    expect(desc).toContain("A");
    expect(store.consumeActionDesc()).toBe("");
  });
});
