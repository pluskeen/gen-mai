/**
 * 单宗族模型的写入辅助（纯函数，供快速添加弹框与测试复用）。
 *
 * 规则见 docs/clan-model.md：一棵族谱只沿一个宗族追溯，
 * 每段婚姻 / 伴侣关系里只有一方是本谱族人，另一方是外来配偶。
 */
import { CHILD_TYPES, RelationType, UNION_TYPES } from "../config/relationTypes";
import { attrsOf } from "./unionAttrs";

/**
 * 已有父/母能否改为外来配偶，把本谱主线让给新建的另一位父/母。
 *
 * 只允许在已有父/母还没有任何本谱关系时对调：
 * - 本人是本谱族人；
 * - 没有父母（作为子女的亲子边）、没有兄弟姐妹、没有任何婚姻 / 伴侣；
 * - 名下子女没有其他直接父/母，且本人未被其他亲子边记为另一方，
 *   否则对调后会留下双主线父母或丢失原本的另一方。
 */
export function canTransferMainline(fromId, members, relationships) {
  const from = members.find((m) => m.id === fromId);
  if (!from || from.isSpouseMember) return false;

  for (const r of relationships) {
    if (UNION_TYPES.has(r.relationType) && (r.memberId === fromId || r.relatedId === fromId)) {
      return false;
    }
    if (r.relationType === RelationType.SIBLING && (r.memberId === fromId || r.relatedId === fromId)) {
      return false;
    }
    if (CHILD_TYPES.has(r.relationType) && r.relatedId === fromId) return false;
    if (CHILD_TYPES.has(r.relationType) && attrsOf(r).otherParentId === fromId) return false;
  }

  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType) || r.memberId !== fromId) continue;
    if (attrsOf(r).otherParentId != null) return false;
    const childId = r.relatedId;
    const hasOtherParent = relationships.some(
      (x) =>
        x !== r &&
        CHILD_TYPES.has(x.relationType) &&
        x.relatedId === childId &&
        x.memberId !== fromId,
    );
    if (hasOtherParent) return false;
  }

  return true;
}

/**
 * 对调主线时要迁移的亲子边：把 fromId 名下所有亲子边改挂到 toId，
 * 并在边上把另一方指向 fromId（fromId 由此成为外来配偶）。
 */
export function planMainlineTransfer(fromId, toId, relationships) {
  return relationships
    .filter((r) => CHILD_TYPES.has(r.relationType) && r.memberId === fromId)
    .map((r) => ({
      relId: r.id,
      memberId: toId,
      attrs: { ...attrsOf(r), otherParentId: fromId },
    }));
}
