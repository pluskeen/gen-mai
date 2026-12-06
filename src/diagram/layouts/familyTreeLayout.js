import { buildFamilyUnitGraph } from "./familyUnits";
import { buildUnitCards } from "./unitCards";
import { computeCompactPositions } from "./compactTree";

export function buildFamilyTreeLayout({
  members,
  relationships,
  currentMemberId,
  options = {},
  direction = "vertical",
}) {
  if (!members?.length) return [];

  const CARD_W = options.cardW ?? 88;
  const CARD_H = options.cardH ?? 120;
  const PAD_X = options.padX ?? 6;
  const PAD_Y = options.padY ?? 6;
  // 配偶间距需容纳单元内婚姻短线
  const SPOUSE_GAP = options.spouseGap ?? 12;
  const UNIT_H = options.unitH ?? CARD_H + PAD_Y * 2;
  const SIBLING_GAP = options.siblingGap ?? 40;
  const GENERATION_GAP = options.generationGap ?? 72;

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

  function unitW(u) {
    const cnt = 1 + u.allSpouseEntries.length;
    return PAD_X * 2 + CARD_W * cnt + SPOUSE_GAP * (cnt - 1);
  }

  const mainSize = (idx) => (isVertical ? unitW(rawUnits[idx]) : UNIT_H);
  const crossSize = (idx) => (isVertical ? UNIT_H : unitW(rawUnits[idx]));

  const spreadPos = computeCompactPositions({
    roots,
    childrenOf,
    getMainSize: mainSize,
    siblingGap: SIBLING_GAP,
  });

  // Band units by generation along the cross axis, centering narrower
  // units within the widest one at the same level (mirrors how a couple
  // with more spouses takes more room than a single-member unit).
  const maxCrossByLevel = new Map();
  rawUnits.forEach((_, idx) => {
    const l = level.get(idx);
    maxCrossByLevel.set(l, Math.max(maxCrossByLevel.get(l) ?? 0, crossSize(idx)));
  });

  const levelOffset = new Map();
  let cursor = 0;
  [...maxCrossByLevel.keys()]
    .sort((a, b) => a - b)
    .forEach((l) => {
      levelOffset.set(l, cursor);
      cursor += maxCrossByLevel.get(l) + GENERATION_GAP;
    });

  return rawUnits.map((u, idx) => {
    const l = level.get(idx);
    const bandStart = levelOffset.get(l);
    const centerOffset = (maxCrossByLevel.get(l) - crossSize(idx)) / 2;
    const spread = spreadPos.get(idx);
    const cardCount = 1 + u.allSpouseEntries.length;
    const coupleSpan = CARD_W * cardCount + SPOUSE_GAP * Math.max(0, cardCount - 1);
    // 亲子线锚在整组卡片中心（夫妻中缝），避免多配偶时误从主成员单点出线
    const coupleCX = PAD_X + coupleSpan / 2;
    const coupleCY = PAD_Y + CARD_H / 2;
    // 各卡片中心（相对单元左缘），供按夫妻出线锚点使用
    const cardCenters = Array.from(
      { length: cardCount },
      (_, i) => PAD_X + i * (CARD_W + SPOUSE_GAP) + CARD_W / 2,
    );

    return {
      id: u.mainId,
      x: isVertical ? spread : bandStart + centerOffset,
      y: isVertical ? bandStart + centerOffset : spread,
      w: isVertical ? unitW(u) : crossSize(idx),
      h: isVertical ? crossSize(idx) : mainSize(idx),
      cards: cardsByUnit[idx],
      parentChips: parentChipsByUnit[idx],
      sharedSpouses: sharedSpousesByUnit[idx],
      mainCX: PAD_X + CARD_W / 2,
      mainCY: PAD_Y + CARD_H / 2,
      coupleCX,
      coupleCY,
      cardCenters,
    };
  });
}
