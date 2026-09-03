import {
  ADOPTED_TYPES,
  Gender,
  PARENT_FIRST_TYPES,
  RelationType,
  SPOUSE_TYPES,
} from "../../config/relationTypes";

const COLOR = {
  male: {
    fill: "#edf3fa",
    stroke: "#3d6e99",
    avatar: "#b0cce0",
    name: "#1c3f62",
  },
  female: {
    fill: "#faeef2",
    stroke: "#b05070",
    avatar: "#e8b8c5",
    name: "#7a2840",
  },
  male_deceased: {
    fill: "#e6ecf2",
    stroke: "#6888a0",
    avatar: "#aabecf",
    name: "#3a5567",
  },
  female_deceased: {
    fill: "#f2e8ec",
    stroke: "#a07285",
    avatar: "#cdb0ba",
    name: "#6b3f50",
  },
  ex: {
    fill: "#eef5f3",
    stroke: "#5a8f82",
    avatar: "#afd4cc",
    name: "#2e6259",
  },
};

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
    isAdopted: adoptedIds.has(member.id),
    spouseBadge: spouseBadge(relType, marriageNum, totalMarriages),
    fill: scheme.fill,
    stroke: isCurrent ? "#c1392b" : scheme.stroke,
    avatarFill: scheme.avatar,
    nameFill: scheme.name,
    cardIndex,
    deathDate: member.deathDate || null,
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
