import { ElMessage } from "element-plus";
import { nextTick } from "vue";

/** 按数据校验问题里的 memberId 定位成员；member.id 可能是数字也可能是字符串，兜底做一次字符串比较 */
export function findMemberByIssue(issue, treeStore) {
  if (!issue) return null;
  const id = issue.memberId;
  if (id == null) return null;
  return treeStore.memberMap.get(id) ?? treeStore.members.find((m) => String(m.id) === String(id)) ?? null;
}

/** 数据健康中心「定位」/「编辑」两个跳转动作，依赖注入 treeStore/familyTreeRef/openEditDialog 便于解耦测试 */
export function useIssueNavigation({ treeStore, familyTreeRef, openEditDialog }) {
  function handleLocateIssue(issue) {
    const member = findMemberByIssue(issue, treeStore);
    if (!member) {
      ElMessage.warning("该问题无法定位到有效成员");
      return;
    }

    treeStore.setCurrentMember(member);
    nextTick(() => {
      setTimeout(() => familyTreeRef.value?.focusMember?.(member.id), 40);
    });
  }

  function handleEditIssueMember(issue) {
    const member = findMemberByIssue(issue, treeStore);
    if (!member) {
      ElMessage.warning("该问题无法打开成员编辑");
      return;
    }
    handleLocateIssue(issue);
    openEditDialog(member);
  }

  return { handleLocateIssue, handleEditIssueMember };
}
