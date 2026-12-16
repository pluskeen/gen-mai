/**
 * 变更包的依赖完整性校验（服务端，提交时）。
 *
 * 只做「包内自身一致性」检查 —— 不跨包、不查正式树。
 *
 * 为什么刻意不校验「关系端点是否已存在于正式树」：
 *   提交是相对基线的全量差集，且提交后基线会推进。于是连续提交时，
 *   第 2 包里的关系完全可能指向第 1 包新增、而 owner 尚未审合的成员
 *   （此时它不在正式树里，也不在第 2 包内）。若在提交时要求端点已存在，
 *   会把「协作者连着加两个人」这种最普通的操作直接拦掉。
 *
 *   正确的兜底在两处，脏数据进不了正式树：
 *     1. 接受时 —— 前端 planClosure 会把悬空关系判为 blocked，不写入；
 *     2. 发布时 —— push_tree 的 GT001（关系端点不存在）拒绝整棵树。
 *
 * keep 在提交时的只有「同包内」判定，它不会误伤跨包依赖。
 */

/** 规范化后的条目（snake_case，见 index.ts 的 normalizeItem） */
export interface ChangeItem {
  /** 包内顺序（normalizeItem 按数组下标写入），应用时用于保序 */
  sort_index?:        number;
  kind:               string;
  target_member_id?:  number | null;
  target_relation_id?: number | null;
  before?:            Record<string, unknown>;
  /**
   * relation_* 的 after 是关系字段（新增时两端齐全、更新时是字段级差集）；
   * member_* / alias_update 则是各自的字段。这里统一放宽为字典，
   * 具体字段由下方 toMemberId 按需取值并判空。
   */
  after?:             Record<string, unknown> | null;
  status?:            string;
}

interface TouchedRelation {
  kind:      string;
  memberId:  number | null;
  relatedId: number | null;
}

export interface DependencyResult {
  error: string | null;
}

/**
 * @param items 规范化后的条目（snake_case）
 */
export function checkDependencies(items: ChangeItem[]): DependencyResult {
  const addedMembers = new Set<number>();
  const deletedMembers = new Set<number>();
  const touchedRelations: TouchedRelation[] = [];

  for (const it of items) {
    const memberId = it.target_member_id;
    if (it.kind === "member_add" && memberId !== null && memberId !== undefined) {
      addedMembers.add(memberId);
    }
    if (it.kind === "member_delete" && memberId !== null && memberId !== undefined) {
      deletedMembers.add(memberId);
    }
    // relation_add 看 after；relation_update 改的可能是端点，也要校验
    if (it.kind === "relation_add" || it.kind === "relation_update") {
      touchedRelations.push({
        kind:      it.kind,
        memberId:  toMemberId(it.after?.memberId),
        relatedId: toMemberId(it.after?.relatedId),
      });
    }
  }

  for (const rel of touchedRelations) {
    // relation_update 的 after 是字段级差集（changeDiff 只放变化字段），
    // 端点通常不在其中 —— 所以「只给出一端」是合法的，不能强制要求两端。
    const endpoints = [rel.memberId, rel.relatedId].filter(
      (id): id is number => id !== null,
    );

    if (rel.kind === "relation_add" && endpoints.length < 2) {
      return { error: "新增关系缺少两端成员" };
    }
    if (endpoints.length === 2 && endpoints[0] === endpoints[1]) {
      return { error: "关系两端不能是同一成员" };
    }

    for (const endpoint of endpoints) {
      // 同包内：关系不能指向本包正在删除的成员（除非同包又加回来）
      if (deletedMembers.has(endpoint) && !addedMembers.has(endpoint)) {
        return { error: "关系指向了同包删除的成员" };
      }
    }
  }

  return { error: null };
}

function toMemberId(value: unknown): number | null {
  // 注意 Number(null) === 0、Number('') === 0，都会伪装成合法 id 0。
  // 显式排除「空值」，避免下游把 0 当成真实成员 id。
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
