import { ElMessage, ElMessageBox } from "element-plus";
import { buildPreviewHtml, describeGraphChanges } from "../domain/changePreview";

/**
 * 族谱写入的「先试跑、再确认、后提交」会话。
 * 试跑期间 recorder 非空：提示只收集不弹出，弹框也不关闭。
 * @param {{ treeStore: object, close: (v: boolean) => void }} options
 */
export function useGraphWritePreview({ treeStore, close }) {
  let recorder = null;

  const notify = {
    success(msg) {
      if (!recorder) ElMessage.success(msg);
    },
    warning(msg) {
      if (recorder) recorder.push({ type: "warning", text: msg });
      else ElMessage.warning(msg);
    },
    error(msg) {
      if (recorder) recorder.push({ type: "error", text: msg });
      else ElMessage.error(msg);
    },
  };

  function finish() {
    if (!recorder) close(false);
  }

  const cloneRows = (rows) => JSON.parse(JSON.stringify(rows ?? []));

  /**
   * 在克隆数据上同步试跑 run，结束后还原 store。
   * 必须同步：中间不能让出事件循环，否则 watch 等异步回调会读到试跑状态。
   */
  function simulate(run) {
    const origMembers = treeStore.members;
    const origRels = treeStore.relationships;
    const origBin = treeStore.recycleBin;
    treeStore.members = cloneRows(origMembers);
    treeStore.relationships = cloneRows(origRels);
    treeStore.recycleBin = cloneRows(origBin);
    recorder = [];
    try {
      run();
      return {
        notes: recorder,
        members: treeStore.members,
        relationships: treeStore.relationships,
        beforeMembers: origMembers,
        beforeRels: origRels,
      };
    } finally {
      recorder = null;
      treeStore.members = origMembers;
      treeStore.relationships = origRels;
      treeStore.recycleBin = origBin;
      treeStore.consumeActionDesc();
    }
  }

  /**
   * 试跑 → 阻断错误直接报错 → 弹出变更预览 → 确认后正式写入。
   * @param {{ run: () => void, birthDate?: string|null, warnMissingBirth?: boolean }} options
   */
  async function previewThenCommit({ run, birthDate = null, warnMissingBirth = true }) {
    let sim;
    try {
      sim = simulate(run);
    } catch {
      ElMessage.error("添加失败");
      return false;
    }

    const blocking = sim.notes.filter((n) => n.type === "error");
    if (blocking.length) {
      blocking.forEach((n) => ElMessage.error(n.text));
      return false;
    }

    const changeLines = describeGraphChanges({
      beforeMembers: sim.beforeMembers,
      beforeRels: sim.beforeRels,
      afterMembers: sim.members,
      afterRels: sim.relationships,
    });
    if (!changeLines.length) return false;

    const warnings = sim.notes.filter((n) => n.type === "warning").map((n) => n.text);
    if (warnMissingBirth && !birthDate) {
      warnings.unshift("未填写出生日期，将影响称呼的推导精度");
    }

    try {
      await ElMessageBox.confirm(buildPreviewHtml(changeLines, warnings), "确认添加", {
        confirmButtonText: "确认添加",
        cancelButtonText: "返回修改",
        type: warnings.length ? "warning" : "info",
        dangerouslyUseHTMLString: true,
      });
    } catch {
      return false;
    }

    try {
      run();
      return true;
    } catch {
      ElMessage.error("添加失败");
      return false;
    }
  }

  return { notify, finish, simulate, previewThenCommit };
}
