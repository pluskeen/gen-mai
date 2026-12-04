import { ElMessage, ElMessageBox } from "element-plus";
import { ref } from "vue";
import { useQuickAdd } from "./useQuickAdd";

/**
 * 主应用对话框状态与打开入口，从 Home 编排中抽离。
 */
export function useHomeDialogs(treeStore, { onAfterSample } = {}) {
  const showHistory = ref(false);
  const addMemberDialogVisible = ref(false);
  const editDialogVisible = ref(false);
  const spouseMemberDialogVisible = ref(false);
  const relationManagerVisible = ref(false);
  const showKinshipReview = ref(false);
  const sampleDialogVisible = ref(false);
  const editingMember = ref(null);
  const spouseMember = ref(null);
  const relationMember = ref(null);

  const {
    quickAddDialogVisible,
    quickAddMode,
    quickAddAnchorMember,
    handleFamilyTreeQuickAdd,
    handleSideQuickAdd,
  } = useQuickAdd(treeStore);

  function showAddMemberDialog() {
    addMemberDialogVisible.value = true;
  }

  function openEditDialog(member) {
    editingMember.value = member;
    editDialogVisible.value = true;
  }

  function openSpouseMemberDialog(member) {
    spouseMember.value = member;
    spouseMemberDialogVisible.value = true;
  }

  function handleSideSpouseMemberManage() {
    if (treeStore.currentMember) openSpouseMemberDialog(treeStore.currentMember);
  }

  function openRelationManager(member) {
    relationMember.value = member;
    relationManagerVisible.value = true;
  }

  async function handleSampleGenerated({ members, rels }) {
    await treeStore.bulkImport(
      members,
      rels,
      `生成示例族谱：${members.length}位成员，${rels.length}条关系`,
    );
    ElMessage.success(`已生成 ${members.length} 位成员`);
    onAfterSample?.();
  }

  async function handleClearAll() {
    try {
      await ElMessageBox.confirm(
        "此操作将清除全部成员与关系数据，且无法恢复，是否确认？",
        "清除图谱",
        {
          confirmButtonText: "确认清除",
          cancelButtonText: "取消",
          type: "warning",
          confirmButtonClass: "el-button--danger",
        },
      );
      await treeStore.clearAll();
      ElMessage.success("图谱已清除");
    } catch {
      /* 用户取消 */
    }
  }

  async function handleDeleteMember(member) {
    try {
      await ElMessageBox.confirm(
        `确定要删除「${member.name}」吗？相关关系数据也将一并删除。`,
        "删除成员",
        {
          confirmButtonText: "确认删除",
          cancelButtonText: "取消",
          type: "warning",
          confirmButtonClass: "el-button--danger",
        },
      );
      treeStore.deleteMember(member.id);
      ElMessage.success("已删除");
    } catch {
      /* 用户取消 */
    }
  }

  return {
    showHistory,
    addMemberDialogVisible,
    editDialogVisible,
    spouseMemberDialogVisible,
    relationManagerVisible,
    showKinshipReview,
    sampleDialogVisible,
    editingMember,
    spouseMember,
    relationMember,
    quickAddDialogVisible,
    quickAddMode,
    quickAddAnchorMember,
    handleFamilyTreeQuickAdd,
    handleSideQuickAdd,
    showAddMemberDialog,
    openEditDialog,
    openSpouseMemberDialog,
    handleSideSpouseMemberManage,
    openRelationManager,
    handleSampleGenerated,
    handleClearAll,
    handleDeleteMember,
  };
}
