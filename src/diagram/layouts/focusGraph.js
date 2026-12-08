/**
 * 以本人单元为焦点的图变换：本人中心树、直系/旁系分类、旁系折叠。
 */

/** 反转 childrenOf → parentOf */
export function invertParentOf(childrenOf) {
  const parentOf = new Map();
  for (const [parent, kids] of childrenOf) {
    for (const c of kids) parentOf.set(c, parent);
  }
  return parentOf;
}

/** 定位含 currentMemberId 的单元下标 */
export function findUnitIndexByMemberId(rawUnits, memberId) {
  if (memberId == null) return -1;
  return rawUnits.findIndex(
    (u) => u.mainId === memberId || u.allSpouseEntries.some((e) => e.id === memberId),
  );
}

/** 从 ego 向上收集祖先链（不含 ego，近亲在前） */
export function collectAncestorChain(egoIdx, parentOf) {
  const chain = [];
  let cur = parentOf.get(egoIdx);
  while (cur !== undefined) {
    chain.push(cur);
    cur = parentOf.get(cur);
  }
  return chain;
}

/** 从 start 向下收集全部后代（不含 start） */
export function collectDescendants(startIdx, childrenOf) {
  const out = new Set();
  const stack = [...(childrenOf.get(startIdx) ?? [])];
  while (stack.length) {
    const idx = stack.pop();
    if (out.has(idx)) continue;
    out.add(idx);
    for (const c of childrenOf.get(idx) ?? []) stack.push(c);
  }
  return out;
}

/**
 * 直系单元 = 祖先 ∪ 本人 ∪ 本人后代。
 * 旁系 = 其余出现在树上的单元。
 */
export function classifyDirectUnits(egoIdx, childrenOf, parentOf) {
  const direct = new Set([egoIdx]);
  for (const a of collectAncestorChain(egoIdx, parentOf)) direct.add(a);
  for (const d of collectDescendants(egoIdx, childrenOf)) direct.add(d);
  return direct;
}

/**
 * 本人中心：把有效树重根到「祖先脊线 → 同辈 → 各自分支」。
 * 几何仍按纵向（上祖下裔）。
 */
export function buildEgoOrientedTree({ rawUnits, childrenOf, egoIdx }) {
  const parentOf = invertParentOf(childrenOf);
  const ancestorNearFirst = collectAncestorChain(egoIdx, parentOf);
  const ancestorRootFirst = [...ancestorNearFirst].reverse();

  const egoParent = parentOf.get(egoIdx);
  const siblings =
    egoParent !== undefined
      ? [...(childrenOf.get(egoParent) ?? [])]
      : [egoIdx];

  // 合成 childrenOf：祖先单链接到同辈，同辈各自保留原有后代子树
  const egoChildrenOf = new Map();
  rawUnits.forEach((_, i) => egoChildrenOf.set(i, []));

  for (let i = 0; i < ancestorRootFirst.length - 1; i++) {
    egoChildrenOf.set(ancestorRootFirst[i], [ancestorRootFirst[i + 1]]);
  }
  if (ancestorRootFirst.length) {
    const lastAnc = ancestorRootFirst[ancestorRootFirst.length - 1];
    egoChildrenOf.set(lastAnc, siblings);
  }

  for (const sib of siblings) {
    egoChildrenOf.set(sib, [...(childrenOf.get(sib) ?? [])]);
  }

  // 非同辈、非祖先链上的节点：若是同辈后代，已在上面复制；其余孤立根忽略
  const claimed = new Set([
    ...ancestorRootFirst,
    ...siblings,
  ]);
  function claimDesc(idx) {
    for (const c of egoChildrenOf.get(idx) ?? []) {
      if (claimed.has(c)) continue;
      claimed.add(c);
      claimDesc(c);
    }
  }
  for (const sib of siblings) claimDesc(sib);

  const level = new Map();
  const roots = ancestorRootFirst.length ? [ancestorRootFirst[0]] : siblings;

  function visit(idx, depth) {
    level.set(idx, depth);
    for (const c of egoChildrenOf.get(idx) ?? []) visit(c, depth + 1);
  }
  roots.forEach((r) => visit(r, 0));

  // 只保留本人相关连通块
  const filteredChildrenOf = new Map();
  for (const idx of claimed) {
    filteredChildrenOf.set(
      idx,
      (egoChildrenOf.get(idx) ?? []).filter((c) => claimed.has(c)),
    );
  }

  return {
    roots: roots.filter((r) => claimed.has(r)),
    childrenOf: filteredChildrenOf,
    level,
    claimed,
    parentOf,
  };
}

/**
 * 直系优先可见集：直系始终可见；展开的父节点下旁系整棵子树可见。
 * @param {Set<string|number>} expandedParentMainIds 已展开旁系的父单元 mainId
 */
export function collectVisibleUnitIndices({
  rawUnits,
  childrenOf,
  directUnits,
  expandedParentMainIds,
}) {
  const visible = new Set(directUnits);

  for (let p = 0; p < rawUnits.length; p++) {
    if (!expandedParentMainIds?.has(rawUnits[p].mainId)) continue;
    for (const c of childrenOf.get(p) ?? []) {
      if (directUnits.has(c)) continue;
      visible.add(c);
      for (const d of collectDescendants(c, childrenOf)) visible.add(d);
    }
  }

  return visible;
}

/** 某父节点下旁系子女数量（用于折叠按钮） */
export function countCollateralChildren(parentIdx, childrenOf, directUnits) {
  return (childrenOf.get(parentIdx) ?? []).filter((c) => !directUnits.has(c)).length;
}
