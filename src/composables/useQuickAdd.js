import { ref } from "vue";

/** 收拢族谱画布/侧边栏两处入口共用的"快速添加"弹框状态与打开逻辑 */
export function useQuickAdd(treeStore) {
  const quickAddDialogVisible = ref(false);
  const quickAddMode = ref("child");
  const quickAddAnchorMember = ref(null);
  /** 添加子女时预选的另一方（成员 id / UNKNOWN_PARENT），由家庭面板的分组入口传入 */
  const quickAddPresetOtherParent = ref(null);

  function openQuickAddDialog(member, mode = "child", presetOtherParent = null) {
    if (!member) return;
    quickAddAnchorMember.value = member;
    quickAddMode.value = mode || "child";
    quickAddPresetOtherParent.value = presetOtherParent;
    quickAddDialogVisible.value = true;
  }

  /** 从某段婚姻 / 伴侣下直接添加子女：另一方已确定 */
  function openChildOfUnion(member, presetOtherParent) {
    openQuickAddDialog(member, "child", presetOtherParent);
  }

  /** @param {object|{member:object, mode?:string}} payload 成员对象，或带 mode 的载荷 */
  function handleFamilyTreeQuickAdd(payload) {
    const member = payload?.member ?? payload;
    const mode = payload?.mode ?? "child";
    openQuickAddDialog(member, mode);
  }

  function handleSideQuickAdd(mode = "child") {
    if (treeStore.currentMember) {
      openQuickAddDialog(treeStore.currentMember, mode);
    }
  }

  return {
    quickAddDialogVisible,
    quickAddMode,
    quickAddAnchorMember,
    quickAddPresetOtherParent,
    openQuickAddDialog,
    openChildOfUnion,
    handleFamilyTreeQuickAdd,
    handleSideQuickAdd,
  };
}
