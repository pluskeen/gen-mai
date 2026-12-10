import { buildFamilyUnitGraph } from "./familyUnits";
import { buildUnitCards } from "./unitCards";
import { computeCompactPositions } from "./compactTree";
import {
  buildBranchFolds,
  collectVisibleUnitIndices,
  defaultExpandedParentMainIds,
} from "./branchFold";

function materializeUnits({
  rawUnits,
  roots,
  childrenOf,
  level,
  cardsByUnit,
  parentChipsByUnit,
  sharedSpousesByUnit,
  options,
  isVertical,
  visibleSet,
  branchFolds,
}) {
  const CARD_W = options.cardW ?? 88;
  const CARD_H = options.cardH ?? 120;
  const PAD_X = options.padX ?? 6;
  const PAD_Y = options.padY ?? 6;
  const SPOUSE_GAP = options.spouseGap ?? 12;
  const SIBLING_GAP = options.siblingGap ?? 40;
  const GENERATION_GAP = options.generationGap ?? 72;
  // 横向树用横卡：配偶在单元内纵向叠放；纵向树用竖卡：配偶并排
  const stackSpouses = !isVertical;

  const indexSet = visibleSet
    ? new Set([...visibleSet].filter((idx) => level.has(idx)))
    : new Set([...level.keys()]);
  const indices = [...indexSet];
  if (!indices.length) return [];

  function unitBox(u) {
    const cnt = 1 + u.allSpouseEntries.length;
    if (stackSpouses) {
      return {
        w: PAD_X * 2 + CARD_W,
        h: PAD_Y * 2 + CARD_H * cnt + SPOUSE_GAP * Math.max(0, cnt - 1),
      };
    }
    return {
      w: PAD_X * 2 + CARD_W * cnt + SPOUSE_GAP * Math.max(0, cnt - 1),
      h: PAD_Y * 2 + CARD_H,
    };
  }

  const mainSize = (idx) => {
    const box = unitBox(rawUnits[idx]);
    return isVertical ? box.w : box.h;
  };
  const crossSize = (idx) => {
    const box = unitBox(rawUnits[idx]);
    return isVertical ? box.h : box.w;
  };

  const visibleChildrenOf = new Map();
  for (const idx of indices) {
    visibleChildrenOf.set(
      idx,
      (childrenOf.get(idx) ?? []).filter((c) => indexSet.has(c)),
    );
  }
  const visibleRoots = roots.filter((r) => indexSet.has(r));

  const spreadPos = computeCompactPositions({
    roots: visibleRoots,
    childrenOf: visibleChildrenOf,
    getMainSize: mainSize,
    siblingGap: SIBLING_GAP,
  });

  const maxCrossByLevel = new Map();
  for (const idx of indices) {
    const l = level.get(idx);
    maxCrossByLevel.set(l, Math.max(maxCrossByLevel.get(l) ?? 0, crossSize(idx)));
  }

  const levelOffset = new Map();
  let cursor = 0;
  [...maxCrossByLevel.keys()]
    .sort((a, b) => a - b)
    .forEach((l) => {
      levelOffset.set(l, cursor);
      cursor += maxCrossByLevel.get(l) + GENERATION_GAP;
    });

  return indices.map((idx) => {
    const u = rawUnits[idx];
    const box = unitBox(u);
    const l = level.get(idx);
    const bandStart = levelOffset.get(l);
    const centerOffset = (maxCrossByLevel.get(l) - crossSize(idx)) / 2;
    const spread = spreadPos.get(idx) ?? 0;
    const cardCount = 1 + u.allSpouseEntries.length;
    const coupleSpan =
      (stackSpouses ? CARD_H : CARD_W) * cardCount +
      SPOUSE_GAP * Math.max(0, cardCount - 1);
    const coupleCX = stackSpouses ? PAD_X + CARD_W / 2 : PAD_X + coupleSpan / 2;
    const coupleCY = stackSpouses ? PAD_Y + coupleSpan / 2 : PAD_Y + CARD_H / 2;
    return {
      id: u.mainId,
      x: isVertical ? spread : bandStart + centerOffset,
      y: isVertical ? bandStart + centerOffset : spread,
      w: box.w,
      h: box.h,
      cards: cardsByUnit[idx],
      parentChips: parentChipsByUnit[idx],
      sharedSpouses: sharedSpousesByUnit[idx],
      mainCX: PAD_X + CARD_W / 2,
      mainCY: PAD_Y + CARD_H / 2,
      coupleCX,
      coupleCY,
      branchFold: branchFolds?.get(idx) ?? null,
    };
  });
}

function applyBranchFolding({ rawUnits, childrenOf, roots, expandedParentIds }) {
  const expanded =
    expandedParentIds ?? defaultExpandedParentMainIds(rawUnits, childrenOf);
  const visibleSet = collectVisibleUnitIndices({
    rawUnits,
    childrenOf,
    roots,
    expandedParentMainIds: expanded,
  });
  const branchFolds = buildBranchFolds({
    rawUnits,
    childrenOf,
    visibleSet,
    expandedParentMainIds: expanded,
  });
  return { visibleSet, branchFolds };
}

export function buildFamilyTreeLayout({
  members,
  relationships,
  currentMemberId,
  options = {},
  direction = "vertical",
  expandedParentIds = null,
}) {
  if (!members?.length) return [];

  const isVertical = direction !== "horizontal";
  const { rawUnits, roots, childrenOf, level } = buildFamilyUnitGraph({
    members,
    relationships,
  });
  const { cardsByUnit, parentChipsByUnit, sharedSpousesByUnit } = buildUnitCards({
    members,
    relationships,
    rawUnits,
    currentMemberId,
  });

  const { visibleSet, branchFolds } = applyBranchFolding({
    rawUnits,
    childrenOf,
    roots,
    expandedParentIds,
  });

  return materializeUnits({
    rawUnits,
    roots,
    childrenOf,
    level,
    cardsByUnit,
    parentChipsByUnit,
    sharedSpousesByUnit,
    options,
    isVertical,
    visibleSet,
    branchFolds,
  });
}

/** 供 UI 重置展开集（默认全展开） */
export function buildDefaultExpandedParentIds({ members, relationships }) {
  if (!members?.length) return new Set();
  const { rawUnits, childrenOf } = buildFamilyUnitGraph({ members, relationships });
  return defaultExpandedParentMainIds(rawUnits, childrenOf);
}
