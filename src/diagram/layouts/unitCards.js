import {
  Gender,
  RelationType,
  UNION_TYPES,
} from "../../config/relationTypes";
import { attrsOf, marriageOrdinalText, parentChildOf } from "../../domain/unionAttrs";
import { previewAvatarSrc } from "../../domain/avatarPresets";

/** 水墨色板：浅纸底 + 性别强调色（侧边条 / 头像） */
const COLOR = {
  male: {
    fill: "#f3eee4",
    stroke: "#b8b0a2",
    accent: "#4a6a7c",
    avatar: "#c5d0d4",
    name: "#2f3f48",
  },
  female: {
    fill: "#f3eee4",
    stroke: "#b8b0a2",
    accent: "#9a5a62",
    avatar: "#d8c6c4",
    name: "#4a3034",
  },
};

const CINNABAR = "#a63d32";

/**
 * 配偶角标：
 *   伴侣            -> 「伴侣」
 *   多段婚姻        -> 「一婚 / 二婚…」，已离婚加「·离」
 *   单段婚姻        -> 空；单段已离婚 -> 「一婚·离」
 */
function spouseBadge({ relType, marriageNum, totalMarriages }) {
  if (!relType) return "";
  if (relType === RelationType.PARTNER) return "伴侣";
  const divorced = relType === RelationType.DIVORCED;
  if (totalMarriages <= 1 && !divorced) return "";
  return divorced ? `${marriageOrdinalText(marriageNum)}·离` : marriageOrdinalText(marriageNum);
}

function makeCard(member, cardIndex, currentMemberId, entry, marriageNum, totalMarriages, appearCount = 1) {
  const relType = entry.relType;
  const isDeceased = !!member.isDeceased || !!member.deathDate;
  const isCurrent = member.id === currentMemberId;
  const isEx = relType === RelationType.DIVORCED;
  const isPartner = relType === RelationType.PARTNER;
  // 已故仅多「故」角标；离婚仍按性别配色
  const scheme = member.gender === Gender.MALE ? COLOR.male : COLOR.female;

  return {
    id: member.id,
    gender: member.gender || Gender.MALE,
    name: member.name,
    avatar: previewAvatarSrc(member.avatar || ""),
    isCurrent,
    isDeceased,
    isDivorced: isEx,
    isPartner,
    spouseBadge: spouseBadge({
      relType,
      marriageNum,
      totalMarriages,
    }),
    fill: scheme.fill,
    stroke: isCurrent ? CINNABAR : scheme.stroke,
    /** 中性描边：海报导出不讲「本人视角」，去掉朱砂描边后回落到这色 */
    strokeNeutral: scheme.stroke,
    accent: scheme.accent,
    avatarFill: scheme.avatar,
    nameFill: scheme.name,
    cardIndex,
    deathDate: member.deathDate || null,
    deathDateLunar: member.deathDateLunar || "",
    rawMember: member,
    /** 同一人在画布上出现的次数；大于 1 时卡片标「N处」 */
    appearCount,
  };
}

function buildParentChips(members, relationships, rawUnits) {
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const idToUnit = new Map();
  rawUnits.forEach((u, idx) => {
    idToUnit.set(u.mainId, idx);
  });
  rawUnits.forEach((u, idx) => {
    u.allSpouseEntries.forEach(({ id }) => {
      if (!idToUnit.has(id)) idToUnit.set(id, idx);
    });
  });
  const membersInUnit = rawUnits.map((u) => {
    const ids = new Set([u.mainId]);
    u.allSpouseEntries.forEach(({ id }) => ids.add(id));
    return ids;
  });

  const chips = rawUnits.map(() => []);
  const chipAdded = new Set();

  // 亲子边 attrs.otherParentId 指明另一方，外来另一方以芯片标在子女卡上。
  const unionCount = new Map();
  for (const r of relationships) {
    if (!UNION_TYPES.has(r.relationType)) continue;
    unionCount.set(r.memberId, (unionCount.get(r.memberId) ?? 0) + 1);
    unionCount.set(r.relatedId, (unionCount.get(r.relatedId) ?? 0) + 1);
  }
  for (const r of relationships) {
    const pc = parentChildOf(r);
    if (!pc) continue;
    const attrs = attrsOf(r);
    if (!("otherParentId" in attrs)) continue;
    const other = memberMap.get(attrs.otherParentId);
    if (!other?.isSpouseMember) continue;
    if (memberMap.get(pc.parentId)?.isSpouseMember) continue;
    // 父/母只有一段结合且另一方就在其单元里时无歧义，不标
    const parentUnit = idToUnit.get(pc.parentId);
    if (
      (unionCount.get(pc.parentId) ?? 0) <= 1 &&
      parentUnit !== undefined &&
      membersInUnit[parentUnit].has(other.id)
    ) continue;
    const cu = idToUnit.get(pc.childId);
    if (cu === undefined || pc.childId !== rawUnits[cu].mainId) continue;
    const chipKey = `${cu}_${other.id}`;
    if (chipAdded.has(chipKey)) continue;
    chipAdded.add(chipKey);
    chips[cu].push({
      id: other.id,
      name: other.name,
      gender: other.gender || "male",
    });
  }

  return chips;
}

export function buildUnitCards({ members, relationships, rawUnits, currentMemberId }) {
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const appearCount = new Map();
  rawUnits.forEach((u) => {
    appearCount.set(u.mainId, (appearCount.get(u.mainId) ?? 0) + 1);
    u.allSpouseEntries.forEach(({ id }) => {
      appearCount.set(id, (appearCount.get(id) ?? 0) + 1);
    });
  });

  const cardsByUnit = rawUnits.map((u) => {
    // 婚次只统计婚姻，非婚伴侣不占婚次
    const totalMarriages = u.allSpouseEntries.filter((e) => e.relType !== RelationType.PARTNER).length;
    let marriageCounter = 0;
    const allEntries = [
      { entry: { id: u.mainId, relType: null }, marriageNum: 0 },
      ...u.allSpouseEntries.map((e) => ({
        entry: e,
        marriageNum: e.relType === RelationType.PARTNER ? 0 : ++marriageCounter,
      })),
    ];

    const cards = [];
    allEntries.forEach(({ entry, marriageNum }, cardIndex) => {
      const m = memberMap.get(entry.id);
      if (!m) return;
      cards.push(
        makeCard(
          m,
          cardIndex,
          currentMemberId,
          entry,
          marriageNum,
          totalMarriages,
          appearCount.get(entry.id) ?? 1,
        ),
      );
    });
    return cards;
  });

  const parentChipsByUnit = buildParentChips(members, relationships, rawUnits);

  return { cardsByUnit, parentChipsByUnit };
}
