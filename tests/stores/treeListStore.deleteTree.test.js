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
 * 「只有一个族谱时也支持删除」的回归测试。
 *
 * 早期 `TreeSwitcher.handleDelete` 用 `trees.length <= 1` 把删除按钮禁用，
 * 用户会被锁死在一棵没用的空树上。现在允许删到零棵，由 Home 的空状态引导页接管。
 */
describe("treeListStore · 删除到零棵", () => {
  it("删掉唯一一棵树后列表为空、激活项置空", () => {
    const list = useTreeListStore();
    const id = list.createTree("孤本族谱");
    list.switchTree(id);

    expect(list.trees).toHaveLength(1);

    list.deleteTree(id);

    expect(list.trees).toHaveLength(0);
    expect(list.activeTreeId).toBeNull();
  });

  it("删除唯一一棵树时同时清掉它的本地数据键", () => {
    const list = useTreeListStore();
    const id = list.createTree("孤本族谱");
    localStorage.setItem(`zu_pu_tree_${id}`, JSON.stringify({ members: [], relationships: [] }));

    list.deleteTree(id);

    expect(localStorage.getItem(`zu_pu_tree_${id}`)).toBeNull();
  });

  it("删除树时连历史、云端时间戳、已提交基线一并清掉", () => {
    const list = useTreeListStore();
    const id = list.createTree("孤本族谱");
    localStorage.setItem(`zu_pu_history_${id}`, JSON.stringify([{ x: 1 }]));
    localStorage.setItem(`zu_pu_cloud_ts_${id}`, "2026-12-15T06:47:31.123456+00:00");
    localStorage.setItem(`zu_pu_cloud_hash_${id}`, "hash-1");
    localStorage.setItem(`zu_pu_cloud_dirty_${id}`, "1");
    localStorage.setItem(`zu_pu_rejected_seen_${id}`, JSON.stringify(["s1"]));
    localStorage.setItem(`zu_pu_accepted_subs_${id}`, JSON.stringify(["s1"]));
    localStorage.setItem(`zu_pu_rejected_subs_${id}`, JSON.stringify([{ id: "s2", note: null }]));
    localStorage.setItem(
      `zu_pu_submitted_base_${id}`,
      JSON.stringify({ cloudUpdatedAt: "2026-12-15T06:47:31.123456+00:00", members: [] }),
    );

    list.deleteTree(id);

    expect(localStorage.getItem(`zu_pu_history_${id}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_cloud_ts_${id}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_cloud_hash_${id}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_cloud_dirty_${id}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_rejected_seen_${id}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_accepted_subs_${id}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_rejected_subs_${id}`)).toBeNull();
    expect(localStorage.getItem(`zu_pu_submitted_base_${id}`)).toBeNull();
  });

  it("多棵树时删掉一棵会切到剩余的树", () => {
    const list = useTreeListStore();
    const a = list.createTree("甲谱");
    const b = list.createTree("乙谱");
    list.switchTree(a);

    list.deleteTree(a);

    expect(list.trees.map((t) => t.id)).toEqual([b]);
    expect(list.activeTreeId).toBe(b);
  });
});
