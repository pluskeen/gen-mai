import { ADOPTED_TYPES, CHILD_TYPES, PARENT_FIRST_TYPES } from "../../config/relationTypes";

export function collectUnitLinks(layoutUnits, relationships) {
  const unitMap = new Map(layoutUnits.map((u) => [u.id, u]));
  const memberToUnit = new Map();

  for (const u of layoutUnits) {
    for (const c of u.cards) memberToUnit.set(c.id, u.id);
  }

  const links = [];
  const dedup = new Set();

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

    const sourceId = memberToUnit.get(parentMId);
    const targetId = memberToUnit.get(childMId);
    if (!sourceId || !targetId || sourceId === targetId) continue;

    const key = `${sourceId}->${targetId}`;
    if (dedup.has(key)) {
      // 同单元对若另有收养关系，升级为收养（供关系着色）
      const existing = links.find((l) => l.key === key);
      if (existing && ADOPTED_TYPES.has(r.relationType)) {
        existing.relationType = r.relationType;
      }
      continue;
    }
    dedup.add(key);

    links.push({
      id: String(r.id ?? key),
      key,
      sourceId,
      targetId,
      relationType: r.relationType,
    });
  }

  return { unitMap, memberToUnit, links };
}

export function buildUnitAdjacency({ layoutUnits, relationships }) {
  const { memberToUnit, links } = collectUnitLinks(layoutUnits ?? [], relationships ?? []);
  const adj = new Map();

  for (const { sourceId, targetId } of links) {
    if (!adj.has(sourceId)) adj.set(sourceId, new Set());
    if (!adj.has(targetId)) adj.set(targetId, new Set());
    adj.get(sourceId).add(targetId);
    adj.get(targetId).add(sourceId);
  }

  return { adj, memberToUnit };
}
