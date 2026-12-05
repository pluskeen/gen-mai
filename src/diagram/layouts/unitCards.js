import {
  ADOPTED_TYPES,
  Gender,
  PARENT_FIRST_TYPES,
  RelationType,
  SPOUSE_TYPES,
} from "../../config/relationTypes";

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
  male_deceased: {
    fill: "#ebe6dc",
    stroke: "#b0aaa0",
    accent: "#6a7e8a",
    avatar: "#b8c2c6",
    name: "#556068",
  },
  female_deceased: {
    fill: "#ebe6dc",
    stroke: "#b0aaa0",
    accent: "#8a6e72",
    avatar: "#cbbab8",
    name: "#6a5558",
  },
  ex: {
    fill: "#f0ece4",
    stroke: "#b0aaa0",
    accent: "#5f7d72",
    avatar: "#c2d0cb",
    name: "#3a524c",
  },
};

const CINNABAR = "#a63d32";

function spouseBadge(relType, marriageNum, totalMarriages) {
  if (!relType) return "";
  if (relType === RelationType.DIVORCED) return `${marriageNum}婚·离`;
  if (totalMarriages <= 1) return "";
  return `${marriageNum}婚`;
}

function makeCard(member, cardIndex, adoptedIds, currentMemberId, relType, marriageNum, totalMarriages) {
  const isDeceased = !!member.isDeceased || !!member.deathDate;
  const isCurrent = member.id === currentMemberId;
  const isEx = relType === RelationType.DIVORCED;
  const scheme = isDeceased
    ? member.gender === Gender.MALE
      ? COLOR.male_deceased
      : COLOR.female_deceased
    : isEx
      ? COLOR.ex
      : member.gender === Gender.MALE
        ? COLOR.male
        : COLOR.female;

  return {
    id: member.id,
    gender: member.gender || Gender.MALE,
    name: member.name,
    avatar: member.avatar || "",
    isCurrent,
    isDeceased,
    isDivorced: isEx,
    isAdopted: adoptedIds.has(member.id),
    spouseBadge: spouseBadge(relType, marriageNum, totalMarriages),
    fill: scheme.fill,
    stroke: isCurrent ? CINNABAR : scheme.stroke,
    accent: scheme.accent,
    avatarFill: scheme.avatar,
    nameFill: scheme.name,
    cardIndex,
    deathDate: member.deathDate || null,
    deathDateLunar: member.deathDateLunar || "",
    rawMember: member,
  };
}

function buildParentChips(members, relationships, rawUnits) {
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const idToUnit = new Map();
  rawUnits.forEach((u, idx) => {
    idToUnit.set(u.mainId, idx);
    u.allSpouseEntries.forEach(({ id }) => idToUnit.set(id, idx));
  });

  const chips = rawUnits.map(() => []);
  const chipAdded = new Set();
  const explicitlyClaimed = new Set();

  for (const m of members) {
    if (!m.isSpouseMember || !m.biologicalChildIds?.length) continue;
    for (const cid of m.biologicalChildIds) explicitlyClaimed.add(cid);
  }

  for (const m of members) {
    if (!m.isSpouseMember) continue;

    let mainSpouseId = null;
    for (const r of relationships) {
      if (!SPOUSE_TYPES.has(r.relationType)) continue;
      if (r.memberId === m.id || r.relatedId === m.id) {
        const otherId = r.memberId === m.id ? r.relatedId : r.memberId;
        if (!memberMap.get(otherId)?.isSpouseMember) {
          mainSpouseId = otherId;
          break;
        }
      }
    }
    if (!mainSpouseId) continue;

    const smSpouseCount = relationships
      .filter(
        (r) =>
          SPOUSE_TYPES.has(r.relationType) &&
          (r.memberId === mainSpouseId || r.relatedId === mainSpouseId),
      )
      .filter((r) => {
        const oid = r.memberId === mainSpouseId ? r.relatedId : r.memberId;
        return memberMap.get(oid)?.isSpouseMember;
      }).length;
    if (smSpouseCount <= 1) continue;

    let effectiveChildIds;
    if (m.biologicalChildIds != null) {
      effectiveChildIds = m.biologicalChildIds;
    } else {
      effectiveChildIds = relationships
        .filter(
          (r) =>
            PARENT_FIRST_TYPES.has(r.relationType) &&
            r.memberId === mainSpouseId,
        )
        .map((r) => r.relatedId)
        .filter((cid) => !explicitlyClaimed.has(cid));
    }

    for (const cid of effectiveChildIds) {
      const cu = idToUnit.get(cid);
      if (cu === undefined) continue;
      if (cid !== rawUnits[cu].mainId) continue;
      const chipKey = `${cu}_${m.id}`;
      if (chipAdded.has(chipKey)) continue;
      chipAdded.add(chipKey);
      chips[cu].push({
        id: m.id,
        name: m.name,
        avatar: m.avatar || "",
        gender: m.gender || "male",
      });
    }
  }

  return chips;
}

export function buildUnitCards({ members, relationships, rawUnits, currentMemberId }) {
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const adoptedIds = new Set(
    relationships
      .filter((r) => ADOPTED_TYPES.has(r.relationType))
      .map((r) => r.relatedId),
  );

  const cardsByUnit = rawUnits.map((u) => {
    const totalMarriages = u.allSpouseEntries.length;
    const allEntries = [
      { id: u.mainId, relType: null, marriageNum: 0 },
      ...u.allSpouseEntries.map((e, i) => ({ ...e, marriageNum: i + 1 })),
    ];

    const cards = [];
    allEntries.forEach(({ id, relType, marriageNum }, cardIndex) => {
      const m = memberMap.get(id);
      if (!m) return;
      cards.push(
        makeCard(m, cardIndex, adoptedIds, currentMemberId, relType, marriageNum, totalMarriages),
      );
    });
    return cards;
  });

  const parentChipsByUnit = buildParentChips(members, relationships, rawUnits);

  return { cardsByUnit, parentChipsByUnit };
}
