import { ref } from "vue";

/**
 * 收拢「快速添加」与「添加子女」两个弹框的打开状态。
 * 家庭面板某段结合下的 + 子女走 AddChildDialog；右键/侧栏快速添加仍走 QuickAddDialog。
 */
export function useQuickAdd(treeStore) {
  const quickAddDialogVisible = ref(false);
  const quickAddMode = ref("child");
  const quickAddAnchorMember = ref(null);

  const addChildDialogVisible = ref(false);
  const addChildAnchorMember = ref(null);
  const addChildPresetOtherParent = ref(null);

  function openQuickAddDialog(member, mode = "child") {
    if (!member) return;
    quickAddAnchorMember.value = member;
    quickAddMode.value = mode || "child";
    quickAddDialogVisible.value = true;
  }

  /** 从某段婚姻 / 伴侣下直接添加子女：另一方已确定，打开瘦弹框并锁定 */
  function openChildOfUnion(member, presetOtherParent) {
    if (!member) return;
    addChildAnchorMember.value = member;
    addChildPresetOtherParent.value = presetOtherParent;
    addChildDialogVisible.value = true;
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
    addChildDialogVisible,
    addChildAnchorMember,
    addChildPresetOtherParent,
    openQuickAddDialog,
    openChildOfUnion,
    handleFamilyTreeQuickAdd,
    handleSideQuickAdd,
  };
}
