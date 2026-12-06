import {
  ADOPTED_TYPES,
  Gender,
  MarriageKind,
  MARRIAGE_KIND_LABEL,
  PARENT_FIRST_TYPES,
  RelationType,
  UNION_TYPES,
} from "../../config/relationTypes";
import { attrsOf, parentChildOf } from "../../domain/unionAttrs";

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

/** 按婚序推断的默认名分：第一段为原配/正室，其后为继室/后夫 */
function defaultKindFor(marriageNum) {
  return marriageNum <= 1 ? MarriageKind.PRINCIPAL : MarriageKind.SUCCESSOR;
}

/**
 * 配偶角标：
 *   伴侣            -> 「伴侣」
 *   多段婚姻 / 非默认名分 -> 「名分·n婚·离」（名分按配偶性别取词）
 *   单段默认名分        -> 空；单段已离婚 -> 「1婚·离」
 */
function spouseBadge({ relType, kind, marriageNum, totalMarriages, gender }) {
  if (!relType) return "";
  if (relType === RelationType.PARTNER) return "伴侣";
  const divorced = relType === RelationType.DIVORCED;
  const showKind = !!kind && (totalMarriages > 1 || kind !== defaultKindFor(marriageNum));
  const kindText = showKind
    ? MARRIAGE_KIND_LABEL[kind]?.[gender === Gender.MALE ? "male" : "female"] ?? ""
    : "";
  const parts = [];
  if (kindText) parts.push(kindText);
  if (totalMarriages > 1 || divorced) parts.push(`${marriageNum}婚`);
  if (divorced) parts.push("离");
  return parts.join("·");
}

function makeCard(member, cardIndex, adoptedIds, currentMemberId, entry, marriageNum, totalMarriages) {
  const relType = entry.relType;
  const isDeceased = !!member.isDeceased || !!member.deathDate;
  const isCurrent = member.id === currentMemberId;
  const isEx = relType === RelationType.DIVORCED;
  const isPartner = relType === RelationType.PARTNER;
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
    isPartner,
    isAdopted: adoptedIds.has(member.id),
    spouseBadge: spouseBadge({
      relType,
      kind: entry.kind,
      marriageNum,
      totalMarriages,
      gender: member.gender,
    }),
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

  // 1) 新数据：亲子边 attrs.otherParentId 指明另一方，外来另一方以芯片标在子女卡上。
  //    父/母只有一段婚姻或伴侣时无歧义，不标。已有 attrs 的子女不再走旧规则。
  const unionCount = new Map();
  for (const r of relationships) {
    if (!UNION_TYPES.has(r.relationType)) continue;
    unionCount.set(r.memberId, (unionCount.get(r.memberId) ?? 0) + 1);
    unionCount.set(r.relatedId, (unionCount.get(r.relatedId) ?? 0) + 1);
  }
  const resolvedByAttrs = new Set();
  for (const r of relationships) {
    const pc = parentChildOf(r);
    if (!pc) continue;
    const attrs = attrsOf(r);
    if (!("otherParentId" in attrs)) continue;
    resolvedByAttrs.add(pc.childId);
    const other = memberMap.get(attrs.otherParentId);
    if (!other?.isSpouseMember) continue;
    if (memberMap.get(pc.parentId)?.isSpouseMember) continue;
    // 父/母只有一段结合且另一方就在其单元里时无歧义，不标；
    // 另一方不在父/母的单元里（一妻多夫等）则必须标
    if (
      (unionCount.get(pc.parentId) ?? 0) <= 1 &&
      idToUnit.get(other.id) === idToUnit.get(pc.parentId)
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

  for (const m of members) {
    if (!m.isSpouseMember || !m.biologicalChildIds?.length) continue;
    for (const cid of m.biologicalChildIds) explicitlyClaimed.add(cid);
  }

  for (const m of members) {
    if (!m.isSpouseMember) continue;

    let mainSpouseId = null;
    for (const r of relationships) {
      if (!UNION_TYPES.has(r.relationType)) continue;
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
          UNION_TYPES.has(r.relationType) &&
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
      if (resolvedByAttrs.has(cid)) continue;
      const cu = idToUnit.get(cid);
      if (cu === undefined) continue;
      if (cid !== rawUnits[cu].mainId) continue;
      const chipKey = `${cu}_${m.id}`;
      if (chipAdded.has(chipKey)) continue;
      chipAdded.add(chipKey);
      chips[cu].push({
        id: m.id,
        name: m.name,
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
        makeCard(m, cardIndex, adoptedIds, currentMemberId, entry, marriageNum, totalMarriages),
      );
    });
    return cards;
  });

  const parentChipsByUnit = buildParentChips(members, relationships, rawUnits);

  // 配偶在别的单元的提示芯片（一妻多夫时，后几位丈夫的单元里不重复画妻子卡片）
  const sharedSpousesByUnit = rawUnits.map((u) =>
    (u.sharedSpouseEntries ?? [])
      .map((e) => {
        const sp = memberMap.get(e.id);
        if (!sp) return null;
        return {
          id: sp.id,
          name: sp.name,
          gender: sp.gender || "female",
          label: e.relType === RelationType.PARTNER ? "伴侣" : "配偶",
        };
      })
      .filter(Boolean),
  );

  return { cardsByUnit, parentChipsByUnit, sharedSpousesByUnit };
}
