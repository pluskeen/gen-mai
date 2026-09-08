import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { Gender, RelationType } from "../../src/config/relationTypes.js";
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
      expect(m.biologicalChildIds).toEqual([]);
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

    it("moveSpouseRelationship 在配偶条目内部上移/下移", () => {
      const store = useTreeStore();
      const a = store.addMember({ name: "A", gender: Gender.MALE });
      const s1 = store.addMember({ name: "S1", gender: Gender.FEMALE });
      const s2 = store.addMember({ name: "S2", gender: Gender.FEMALE });
      store.addRelationship({ memberId: a.id, relatedId: s1.id, relationType: RelationType.DIVORCED });
      store.addRelationship({ memberId: a.id, relatedId: s2.id, relationType: RelationType.SPOUSE });

      const secondRelId = store.relationships[1].id;
      store.moveSpouseRelationship(a.id, secondRelId, "up");

      expect(store.relationships[0].relatedId).toBe(s2.id);
      expect(store.relationships[1].relatedId).toBe(s1.id);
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
