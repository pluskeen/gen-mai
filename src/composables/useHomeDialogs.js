import { ElMessage, ElMessageBox } from "element-plus";
import { ref } from "vue";
import { buildFamilyUnitGraph, countMemberAppearances } from "../diagram/layouts/familyUnits";
import { siblingsLeftParentless } from "../domain/siblingTreeLink";
import { useQuickAdd } from "./useQuickAdd";

/** 删除这些成员后会失去父母的兄弟姐妹名单，用于删除确认框的提醒文案 */
export function parentlessWarning(treeStore, ids) {
  const names = siblingsLeftParentless(ids, treeStore.relationships)
    .map((id) => treeStore.memberMap.get(id)?.name)
    .filter(Boolean);
  return names.length
    ? `\n⚠ 删除后，「${names.join("、")}」将没有父母，兄弟姐妹关系将无法在族谱树中显示。`
    : "";
}

/**
 * 主应用对话框状态与打开入口，从 Home 编排中抽离。
 */
export function useHomeDialogs(treeStore, { onAfterSample } = {}) {
  const showHistory = ref(false);
  const addMemberDialogVisible = ref(false);
  const editDialogVisible = ref(false);
  const spouseMemberDialogVisible = ref(false);
  const marriageManagerVisible = ref(false);
  const showKinshipReview = ref(false);
  const sampleDialogVisible = ref(false);
  const editingMember = ref(null);
  const spouseMember = ref(null);
  const marriageMember = ref(null);

  const {
    quickAddDialogVisible,
    quickAddMode,
    quickAddAnchorMember,
    addChildDialogVisible,
    addChildAnchorMember,
    addChildPresetOtherParent,
    openChildOfUnion,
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

  function openMarriageManager(member) {
    marriageMember.value = member;
    marriageManagerVisible.value = true;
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

  function sharedAppearanceWarning(memberId) {
    const { rawUnits } = buildFamilyUnitGraph({
      members: treeStore.members,
      relationships: treeStore.relationships,
    });
    const n = countMemberAppearances(rawUnits).get(memberId) ?? 1;
    return n > 1 ? `\n⚠ 「${treeStore.memberMap.get(memberId)?.name ?? "该成员"}」出现在 ${n} 个家庭单元，删除后这些位置都会移除。` : "";
  }

  async function handleDeleteMember(member) {
    try {
      await ElMessageBox.confirm(
        `确定要删除「${member.name}」吗？相关关系数据也将一并删除。${parentlessWarning(treeStore, [member.id])}${sharedAppearanceWarning(member.id)}`,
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
    marriageManagerVisible,
    showKinshipReview,
    sampleDialogVisible,
    editingMember,
    spouseMember,
    marriageMember,
    quickAddDialogVisible,
    quickAddMode,
    quickAddAnchorMember,
    addChildDialogVisible,
    addChildAnchorMember,
    addChildPresetOtherParent,
    openChildOfUnion,
    handleFamilyTreeQuickAdd,
    handleSideQuickAdd,
    showAddMemberDialog,
    openEditDialog,
    openSpouseMemberDialog,
    handleSideSpouseMemberManage,
    openMarriageManager,
    handleSampleGenerated,
    handleClearAll,
    handleDeleteMember,
  };
}
