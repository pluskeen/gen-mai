import {
  CHILD_TYPES,
  PARENT_FIRST_TYPES,
  UNION_TYPES,
} from "../../config/relationTypes";
import { attrsOf, listUnionRelations, parentChildOf } from "../../domain/unionAttrs";

function buildRawUnits(members, relationships) {
  const assigned = new Set();
  const rawUnits = [];

  for (const m of members) {
    if (assigned.has(m.id)) continue;
    // 婚姻与非婚伴侣都并入同一家庭单元，按婚序排列
    const spRels = listUnionRelations(m.id, relationships, UNION_TYPES);
    const allSpouseEntries = [];
    // 配偶已排进别的家庭单元（如一妻多夫）：本单元不重复画卡片，记下来以芯片提示
    const sharedSpouseEntries = [];
    for (const r of spRels) {
      const oid = r.memberId === m.id ? r.relatedId : r.memberId;
      if (assigned.has(oid)) {
        sharedSpouseEntries.push({ id: oid, relType: r.relationType });
        continue;
      }
      allSpouseEntries.push({ id: oid, relType: r.relationType, kind: attrsOf(r).kind ?? null });
    }
    assigned.add(m.id);
    allSpouseEntries.forEach(({ id }) => assigned.add(id));
    rawUnits.push({ mainId: m.id, allSpouseEntries, sharedSpouseEntries });
  }

  return rawUnits;
}

function buildUnitParentChildDag(rawUnits, relationships) {
  const idToUnit = new Map();
  rawUnits.forEach((u, idx) => {
    idToUnit.set(u.mainId, idx);
    u.allSpouseEntries.forEach(({ id }) => idToUnit.set(id, idx));
  });

  const unitChildren = rawUnits.map(() => new Set());
  const unitParents = rawUnits.map(() => new Set());

  // 单元内成员 -> 卡片序号（0 为主成员，其后为配偶/伴侣）
  const cardIndexOf = new Map();
  rawUnits.forEach((u) => {
    cardIndexOf.set(u.mainId, 0);
    u.allSpouseEntries.forEach(({ id }, i) => cardIndexOf.set(id, i + 1));
  });
  // 子女单元按「属于哪一对夫妻」分组排序的键：另一方的卡片序号；未标注 / 不详排在已标注之后
  const coupleKey = rawUnits.map(() => new Map());

  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType)) continue;

    const { parentId: parentMId, childId: childMId } = parentChildOf(r);
    const pu = idToUnit.get(parentMId);
    const cu = idToUnit.get(childMId);
    if (pu === undefined || cu === undefined || pu === cu) continue;
    unitChildren[pu].add(cu);
    unitParents[cu].add(pu);

    const otherId = attrsOf(r).otherParentId;
    if (otherId != null && idToUnit.get(otherId) === pu) {
      const key = Math.max(cardIndexOf.get(parentMId) ?? 0, cardIndexOf.get(otherId) ?? 0);
      const prev = coupleKey[pu].get(cu);
      if (prev === undefined || key < prev) coupleKey[pu].set(cu, key);
    }
  }

  // 同一单元的子女按夫妻分组（稳定排序，未标注者保持原有顺序）
  unitChildren.forEach((set, pu) => {
    if (coupleKey[pu].size === 0) return;
    const sorted = [...set]
      .map((cu, i) => ({ cu, i, key: coupleKey[pu].get(cu) ?? Infinity }))
      .sort((a, b) => (a.key - b.key) || (a.i - b.i))
      .map((x) => x.cu);
    unitChildren[pu] = new Set(sorted);
  });

  return { idToUnit, unitChildren, unitParents };
}

function removeCycles(unitChildren, unitParents) {
  const visited = new Array(unitChildren.length).fill(false);
  const visiting = new Array(unitChildren.length).fill(false);

  function visit(idx) {
    if (visiting[idx] || visited[idx]) return;
    visiting[idx] = true;
    for (const c of [...unitChildren[idx]]) {
      if (visiting[c]) {
        unitChildren[idx].delete(c);
        unitParents[c].delete(idx);
      } else {
        visit(c);
      }
    }
    visiting[idx] = false;
    visited[idx] = true;
  }

  unitChildren.forEach((_, i) => {
    if (!visited[i]) visit(i);
  });
}

// unitChildren/unitParents form a DAG when a couple's two members each have
// their own parent unit (in-laws). Resolve it into a renderable tree: each
// unit is claimed by the first parent that reaches it via depth-first walk
// from the roots, in unitChildren iteration order.
function resolveEffectiveTree(roots, unitChildren) {
  const childrenOf = new Map();
  const level = new Map();
  const claimed = new Set(roots);

  function visit(idx, depth) {
    level.set(idx, depth);
    const kids = [];
    for (const c of unitChildren[idx]) {
      if (claimed.has(c)) continue;
      claimed.add(c);
      kids.push(c);
    }
    childrenOf.set(idx, kids);
    for (const c of kids) visit(c, depth + 1);
  }

  roots.forEach((r) => visit(r, 0));

  return { childrenOf, level };
}

export function buildFamilyUnitGraph({ members, relationships }) {
  const rawUnits = buildRawUnits(members, relationships);
  const { unitChildren, unitParents } = buildUnitParentChildDag(
    rawUnits,
    relationships,
  );

  removeCycles(unitChildren, unitParents);

  const roots = rawUnits
    .map((_, i) => i)
    .filter((i) => unitParents[i].size === 0);

  const { childrenOf, level } = resolveEffectiveTree(roots, unitChildren);

  return { rawUnits, roots, childrenOf, level };
}
