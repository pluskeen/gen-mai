/**
 * 族谱树支展开 / 收起（标准折叠：收起隐藏全部子女）。
 */

/** 有子女的父单元 mainId */
export function listParentMainIdsWithChildren(rawUnits, childrenOf) {
  const ids = [];
  for (let p = 0; p < rawUnits.length; p++) {
    if ((childrenOf.get(p) ?? []).length) ids.push(rawUnits[p].mainId);
  }
  return ids;
}

/** 默认全展开 */
export function defaultExpandedParentMainIds(rawUnits, childrenOf) {
  return new Set(listParentMainIdsWithChildren(rawUnits, childrenOf));
}

/**
 * 族谱数据变化后调和展开集：
 * - previousExpanded 为 null：继续跟随默认全展开
 * - 仍存在且原先展开的保持展开；新出现的可折叠父节点默认展开；已删除的丢掉
 */
export function reconcileExpandedParentIds(
  previousExpanded,
  previousFoldable,
  nextFoldable,
) {
  if (previousExpanded == null) return null;
  const prevFold = previousFoldable ?? new Set();
  const next = new Set();
  for (const id of nextFoldable) {
    if (previousExpanded.has(id) || !prevFold.has(id)) next.add(id);
  }
  return next;
}

/**
 * 从 roots 出发，仅当父节点展开时露出其全部子女。
 */
export function collectVisibleUnitIndices({
  rawUnits,
  childrenOf,
  roots = [],
  expandedParentMainIds,
}) {
  const expanded = expandedParentMainIds ?? new Set();
  const visible = new Set();

  function revealFrom(idx) {
    if (!expanded.has(rawUnits[idx].mainId)) return;
    for (const c of childrenOf.get(idx) ?? []) {
      if (visible.has(c)) continue;
      visible.add(c);
      revealFrom(c);
    }
  }

  for (const r of roots) {
    visible.add(r);
    revealFrom(r);
  }

  return visible;
}

/**
 * 可见父节点上的展开/收起控件（有子女即可）。
 * count = 直接下级单元数。
 */
export function buildBranchFolds({
  rawUnits,
  childrenOf,
  visibleSet,
  expandedParentMainIds,
}) {
  const expanded = expandedParentMainIds ?? new Set();
  const folds = new Map();
  for (const p of visibleSet) {
    const kids = childrenOf.get(p) ?? [];
    if (!kids.length) continue;
    folds.set(p, {
      count: kids.length,
      expanded: expanded.has(rawUnits[p].mainId),
    });
  }
  return folds;
}
