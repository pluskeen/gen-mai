import { beforeEach, describe, expect, it } from "vitest";
import {
  clearHistory,
  getSnapshots,
  isHistoryPaused,
  pauseHistory,
  pushSnapshot,
  resetHistoryPauseForTests,
  resumeHistory,
} from "../../src/services/historyService.js";
import { installLocalStorageMock } from "../helpers/localStorageMock.js";

installLocalStorageMock();

describe("historyService", () => {
  beforeEach(() => {
    localStorage.clear();
    resetHistoryPauseForTests();
  });

  it("getSnapshots 对空历史返回空数组", () => {
    expect(getSnapshots("tree-1")).toEqual([]);
  });

  it("pushSnapshot 追加快照且最新在前", () => {
    pushSnapshot("tree-1", "新增成员", { members: [{ id: 1 }], relationships: [], kinshipMode: "default" });
    pushSnapshot("tree-1", "删除成员", { members: [], relationships: [], kinshipMode: "default" });

    const snapshots = getSnapshots("tree-1");
    expect(snapshots).toHaveLength(2);
    expect(snapshots[0].desc).toBe("删除成员");
    expect(snapshots[1].desc).toBe("新增成员");
  });

  it("快照深拷贝 members/relationships，不与调用方共享引用", () => {
    const members = [{ id: 1, name: "A" }];
    pushSnapshot("tree-1", "test", { members, relationships: [], kinshipMode: "default" });

    members[0].name = "B";

    expect(getSnapshots("tree-1")[0].members[0].name).toBe("A");
  });

  it("超出上限（10条）时自动裁剪最旧的记录", () => {
    for (let i = 0; i < 25; i++) {
      pushSnapshot("tree-1", `第${i}次修改`, { members: [], relationships: [], kinshipMode: "default" });
    }

    const snapshots = getSnapshots("tree-1");
    expect(snapshots).toHaveLength(10);
    expect(snapshots[0].desc).toBe("第24次修改");
    expect(snapshots[9].desc).toBe("第15次修改");
  });

  it("不同 treeId 的历史互相隔离", () => {
    pushSnapshot("tree-a", "A的修改", { members: [], relationships: [], kinshipMode: "default" });
    pushSnapshot("tree-b", "B的修改", { members: [], relationships: [], kinshipMode: "default" });

    expect(getSnapshots("tree-a")).toHaveLength(1);
    expect(getSnapshots("tree-b")).toHaveLength(1);
    expect(getSnapshots("tree-a")[0].desc).toBe("A的修改");
  });

  it("clearHistory 清除指定族谱的全部历史", () => {
    pushSnapshot("tree-1", "test", { members: [], relationships: [], kinshipMode: "default" });

    clearHistory("tree-1");

    expect(getSnapshots("tree-1")).toEqual([]);
  });

  it("getSnapshots 对脏数据返回空数组而不抛错", () => {
    localStorage.setItem("zu_pu_history_tree-1", "{not-json");

    expect(getSnapshots("tree-1")).toEqual([]);
  });

  it("pauseHistory 期间 pushSnapshot 不入栈，支持嵌套", () => {
    pauseHistory();
    expect(isHistoryPaused()).toBe(true);
    pushSnapshot("tree-1", "试跑", { members: [{ id: 1 }], relationships: [], kinshipMode: "default" });
    expect(getSnapshots("tree-1")).toEqual([]);

    pauseHistory();
    resumeHistory();
    expect(isHistoryPaused()).toBe(true);
    resumeHistory();
    expect(isHistoryPaused()).toBe(false);

    pushSnapshot("tree-1", "正式", { members: [{ id: 2 }], relationships: [], kinshipMode: "default" });
    expect(getSnapshots("tree-1")).toHaveLength(1);
    expect(getSnapshots("tree-1")[0].desc).toBe("正式");
  });
});
