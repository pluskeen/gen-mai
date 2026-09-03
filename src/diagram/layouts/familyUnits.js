import {
  CHILD_TYPES,
  PARENT_FIRST_TYPES,
  SPOUSE_TYPES,
} from "../../config/relationTypes";

function buildRawUnits(members, relationships) {
  const assigned = new Set();
  const rawUnits = [];

  for (const m of members) {
    if (assigned.has(m.id)) continue;
    const spRels = relationships.filter(
      (r) =>
        SPOUSE_TYPES.has(r.relationType) &&
        (r.memberId === m.id || r.relatedId === m.id),
    );
    const allSpouseEntries = [];
    for (const r of spRels) {
      const oid = r.memberId === m.id ? r.relatedId : r.memberId;
      if (assigned.has(oid)) continue;
      allSpouseEntries.push({ id: oid, relType: r.relationType });
    }
    assigned.add(m.id);
    allSpouseEntries.forEach(({ id }) => assigned.add(id));
    rawUnits.push({ mainId: m.id, allSpouseEntries });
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

  for (const r of relationships) {
    if (!CHILD_TYPES.has(r.relationType)) continue;

    let parentMId;
    let childMId;
    if (PARENT_FIRST_TYPES.has(r.relationType)) {
      parentMId = r.memberId;
      childMId = r.relatedId;
    } else {
      childMId = r.memberId;
      parentMId = r.relatedId;
    }
    const pu = idToUnit.get(parentMId);
    const cu = idToUnit.get(childMId);
    if (pu === undefined || cu === undefined || pu === cu) continue;
    unitChildren[pu].add(cu);
    unitParents[cu].add(pu);
  }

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
