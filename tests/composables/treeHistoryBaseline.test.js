import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import { beforeEach, describe, expect, it } from "vitest";
import { Gender } from "../../src/config/relationTypes.js";
import { useCloudSync } from "../../src/composables/useCloudSync.js";
import {
  getSnapshots,
  pauseHistory,
  resetHistoryPauseForTests,
  resumeHistory,
} from "../../src/services/historyService.js";
import { useAuthStore } from "../../src/stores/authStore.js";
import { useTreeListStore } from "../../src/stores/treeListStore.js";
import { useTreeStore } from "../../src/stores/treeStore.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

installLocalStorageMock();

describe("操作历史：操作前快照", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    resetHistoryPauseForTests();

    const list = useTreeListStore();
    const id = list.createTree("测试族谱");
    list.activeTreeId = id;
    useAuthStore(); // 初始化，保持未登录以免走云同步
    useCloudSync();
  });

  it("删除成员时入栈的是删除前状态，恢复后成员还在", async () => {
    const store = useTreeStore();
    const list = useTreeListStore();
    const treeId = list.activeTreeId;

    store.addMember({ name: "张三", gender: Gender.MALE });
    await nextTick();

    store.addMember({ name: "李四", gender: Gender.FEMALE });
    await nextTick();

    expect(store.members).toHaveLength(2);
    store.deleteMember(store.members.find((m) => m.name === "李四").id);
    await nextTick();

    const snaps = getSnapshots(treeId);
    expect(snaps[0].desc).toContain("删除成员【李四】");
    expect(snaps[0].members.map((m) => m.name).sort()).toEqual(["张三", "李四"]);

    pauseHistory();
    try {
      store.applyHistorySnapshot(snaps[0]);
    } finally {
      resumeHistory();
    }
    expect(store.members.map((m) => m.name).sort()).toEqual(["张三", "李四"]);
  });

  it("pauseHistory 期间的试跑变更不入栈", async () => {
    const store = useTreeStore();
    const list = useTreeListStore();
    const treeId = list.activeTreeId;

    store.addMember({ name: "甲", gender: Gender.MALE });
    await nextTick();
    const before = getSnapshots(treeId).length;

    pauseHistory();
    try {
      store.addMember({ name: "试跑", gender: Gender.MALE });
      await nextTick();
    } finally {
      resumeHistory();
    }

    expect(getSnapshots(treeId)).toHaveLength(before);
  });
});
