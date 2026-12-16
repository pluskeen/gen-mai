import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";

import { useTreeListStore } from "../../src/stores/treeListStore.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

installLocalStorageMock();

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

/**
 * 同账号族谱重名判定，对齐数据库约束 `trees_user_name_unique (user_id, name)`。
 *
 * 为什么前端还要判一次：数据库只在同步时才会拒绝，用户手动建树/改名时
 * 得不到即时反馈。这里保证前端判据与约束一致，避免「前端放过、同步被拒」。
 */
describe("treeListStore · 族谱重名判定", () => {
  const OWNER = "user-a";

  it("同一账号下同名算冲突", () => {
    const list = useTreeListStore();
    list.createTree("家族谱", { ownerUserId: OWNER });

    expect(list.hasTreeNameConflict("家族谱", { ownerUserId: OWNER })).toBe(true);
    expect(list.hasTreeNameConflict("另一个谱", { ownerUserId: OWNER })).toBe(false);
  });

  it("改名时排除自己，否则改回原名会被误判", () => {
    const list = useTreeListStore();
    const id = list.createTree("家族谱", { ownerUserId: OWNER });

    expect(list.hasTreeNameConflict("家族谱", { ownerUserId: OWNER, excludeId: id })).toBe(false);
  });

  it("不同账号之间互不影响", () => {
    const list = useTreeListStore();
    list.createTree("家族谱", { ownerUserId: OWNER });

    expect(list.hasTreeNameConflict("家族谱", { ownerUserId: "user-b" })).toBe(false);
  });

  it("共享给我的同名树不参与（它归属别人）", () => {
    const list = useTreeListStore();
    const id = list.createTree("家族谱", { ownerUserId: OWNER });
    list.trees.find((t) => t.id === id).myRole = "editor";

    expect(list.hasTreeNameConflict("家族谱", { ownerUserId: OWNER })).toBe(false);
  });

  it("首尾空格不构成差异", () => {
    const list = useTreeListStore();
    list.createTree("家族谱", { ownerUserId: OWNER });

    expect(list.hasTreeNameConflict("  家族谱  ", { ownerUserId: OWNER })).toBe(true);
  });

  it("草稿（无归属账号）之间不做约束", () => {
    const list = useTreeListStore();
    list.createTree("草稿谱");

    expect(list.hasTreeNameConflict("草稿谱", { ownerUserId: null })).toBe(false);
  });

  it("不传 ownerUserId 时按 excludeId 那棵树的归属推断", () => {
    const list = useTreeListStore();
    const id = list.createTree("家族谱", { ownerUserId: OWNER });
    list.createTree("另一个谱", { ownerUserId: OWNER });

    expect(list.hasTreeNameConflict("家族谱", { excludeId: id })).toBe(false);
    expect(list.hasTreeNameConflict("另一个谱", { excludeId: id })).toBe(true);
  });

  it("空名称不算冲突（由调用方单独校验）", () => {
    const list = useTreeListStore();
    list.createTree("家族谱", { ownerUserId: OWNER });

    expect(list.hasTreeNameConflict("   ", { ownerUserId: OWNER })).toBe(false);
  });
});
