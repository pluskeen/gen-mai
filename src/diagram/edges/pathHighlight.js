import { buildUnitAdjacency } from "./unitAdjacency";

// 在单元图上 BFS，返回从 fromUnitId 到 toUnitId 的单元 ID 数组（含首尾）
function findUnitPath(fromUnitId, toUnitId, adj) {
  if (fromUnitId === toUnitId) return [fromUnitId];
  const visited = new Set([fromUnitId]);
  const queue = [[fromUnitId]];
  while (queue.length) {
    const path = queue.shift();
    const cur = path[path.length - 1];
    for (const nb of adj.get(cur) ?? []) {
      if (nb === toUnitId) return [...path, nb];
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push([...path, nb]);
      }
    }
  }
  return [];
}

/**
 * 计算 currentMemberId → hoveredMemberId 之间的高亮路径信息。
 * 返回 null 表示无可高亮路径。
 * 同单元（夫妻）hover：无跨代连线；pathMemberIds 含双方，供婚姻短线高亮；
 * 卡片层再用 !isCurrent 过滤，视觉上只强调被 hover 的配偶卡。
 */
export function findHighlightedPath({
  layoutUnits,
  relationships,
  members,
  currentMemberId,
  hoveredMemberId,
  hoveredUnitId = null,
}) {
  if (!currentMemberId || !hoveredMemberId) return null;

  const { adj, memberToUnit } = buildUnitAdjacency({ layoutUnits, relationships });
  const fromUnitId = memberToUnit.get(currentMemberId);
  const toUnitId = hoveredUnitId ?? memberToUnit.get(hoveredMemberId);
  if (!fromUnitId || !toUnitId) return null;

  if (fromUnitId === toUnitId) {
    if (hoveredMemberId === currentMemberId) return null;
    // 同单元（夫妻）：两端入 pathMemberIds，婚姻短线才能判定为在路径上
    const memberMap = new Map((members ?? []).map((m) => [m.id, m]));
    const names = [
      memberMap.get(currentMemberId)?.name,
      memberMap.get(hoveredMemberId)?.name,
    ].filter(Boolean);
    return {
      edgeKeys: new Set(),
      pathMemberIds: new Set([currentMemberId, hoveredMemberId]),
      pathNames: names,
    };
  }

  const path = findUnitPath(fromUnitId, toUnitId, adj);
  if (path.length < 2) return null;

  const edgeKeys = new Set();
  for (let i = 0; i < path.length - 1; i++) {
    edgeKeys.add(`${path[i]}->${path[i + 1]}`);
    edgeKeys.add(`${path[i + 1]}->${path[i]}`);
  }

  const memberMap = new Map((members ?? []).map((m) => [m.id, m]));
  const pathNames = path.map((unitId) => memberMap.get(unitId)?.name ?? "?");
  // 首尾用实际成员名（配偶场景下 unitId 是主线人，不是配偶本人）
  const currentMember = memberMap.get(currentMemberId);
  if (currentMember) pathNames[0] = currentMember.name;
  const hoveredMember = memberMap.get(hoveredMemberId);
  if (hoveredMember) pathNames[pathNames.length - 1] = hoveredMember.name;

  // 路径节点：中间亮主线；首尾始终加入实际成员（含配偶），供婚姻短线判断
  const pathMemberIds = new Set();
  for (const unitId of path) pathMemberIds.add(unitId); // unitId === mainId
  pathMemberIds.add(currentMemberId);
  pathMemberIds.add(hoveredMemberId);

  return { edgeKeys, pathMemberIds, pathNames };
}
