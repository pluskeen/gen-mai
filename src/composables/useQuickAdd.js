import { ref } from "vue";

/** 收拢族谱画布/侧边栏两处入口共用的"快速添加"弹框状态与打开逻辑 */
export function useQuickAdd(treeStore) {
  const quickAddDialogVisible = ref(false);
  const quickAddMode = ref("child");
  const quickAddAnchorMember = ref(null);

  function openQuickAddDialog(member, mode = "child") {
    if (!member) return;
    quickAddAnchorMember.value = member;
    quickAddMode.value = mode || "child";
    quickAddDialogVisible.value = true;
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
    openQuickAddDialog,
    handleFamilyTreeQuickAdd,
    handleSideQuickAdd,
  };
}
