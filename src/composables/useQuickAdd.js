import { ref } from "vue";

/** 收拢族谱画布/侧边栏两处入口共用的"快速添加"弹框状态与打开逻辑 */
export function useQuickAdd(treeStore) {
  const quickAddDialogVisible = ref(false);
  const quickAddMode = ref("child");
  const quickAddAnchorMember = ref(null);

  function openQuickAddDialog(member, mode = "child") {
    quickAddAnchorMember.value = member;
    quickAddMode.value = mode;
    quickAddDialogVisible.value = true;
  }

  function handleFamilyTreeQuickAdd(member) {
    openQuickAddDialog(member, "child");
  }

  function handleSideQuickAdd() {
    if (treeStore.currentMember && !treeStore.currentMember.isSpouseMember) {
      openQuickAddDialog(treeStore.currentMember, "child");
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
