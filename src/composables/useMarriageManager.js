import { ElMessage, ElMessageBox } from "element-plus";
import { computed } from "vue";
import { ACTIVE_SPOUSE_TYPES, Gender, RelationType, UNION_TYPES } from "../config/relationTypes";
import { checkActiveMarriageAllowed, divorceDateIssue, isMonogamy } from "../domain/marriageRules";
import { listUnionRelations, marriageOrdinalText, partnerIdOf } from "../domain/unionAttrs";
import { useTreeListStore } from "../stores/treeListStore";
import { useTreeStore } from "../stores/treeStore";
import { formatDateWithLunar } from "../utils/lunarDate";

/** 结合方式：婚姻 / 非婚伴侣 */
export const UnionMode = Object.freeze({ MARRIAGE: "marriage", PARTNER: "partner" });
/** 婚姻状态：存续 / 已离婚 */
export const MarriageStatus = Object.freeze({ ACTIVE: "active", DIVORCED: "divorced" });

/** 把「结合方式 + 婚姻状态」换算为关系类型 */
function relationTypeOf(unionMode, status) {
  if (unionMode === UnionMode.PARTNER) return RelationType.PARTNER;
  return status === MarriageStatus.DIVORCED ? RelationType.DIVORCED : RelationType.SPOUSE;
}

/** 离婚日期字段：仅已离婚时有效；空值用 undefined（updateRelationship 会删除该字段） */
function divorceAttrsOf(relType, { divorceDate, divorceDateLunar }) {
  if (relType !== RelationType.DIVORCED) return {};
  return { divorceDate: divorceDate || undefined, divorceDateLunar: (divorceDate && divorceDateLunar) || undefined };
}

/**
 * 某成员的婚姻 / 伴侣记录管理：列表、婚序调整、新增与修改。
 * 列表、校验与写库都在这里，管理婚姻的两层弹框与快速添加弹框共用。
 * @param {{ getAnchorMember: () => object|null }} options
 */
export function useMarriageManager({ getAnchorMember }) {
  const treeStore = useTreeStore();
  const treeListStore = useTreeListStore();
  const marriagePolicy = computed(() => treeListStore.activeMarriagePolicy);

  /** 婚姻 / 伴侣记录，按本人视角婚序排列；婚姻按先后记一婚、二婚…，伴侣不占婚次 */
  const marriages = computed(() => {
    const anchor = getAnchorMember();
    if (!anchor) return [];
    let marriageNum = 0;
    return listUnionRelations(anchor.id, treeStore.relationships, UNION_TYPES).map((r) => {
      const spouseId = partnerIdOf(r, anchor.id);
      const spouse = treeStore.memberMap.get(spouseId);
      const isPartner = r.relationType === RelationType.PARTNER;
      const isActive = ACTIVE_SPOUSE_TYPES.has(r.relationType);
      const divorceDate = r.attrs?.divorceDate || "";
      const divorceDateLunar = r.attrs?.divorceDateLunar || "";
      return {
        id: r.id,
        spouseId,
        spouseName: spouse?.name ?? "未知",
        spouseGender: spouse?.gender ?? null,
        spouseBirthDate: spouse?.birthDate ?? null,
        relationType: r.relationType,
        isPartner,
        isActive,
        ordinalText: isPartner ? "伴侣" : marriageOrdinalText(++marriageNum),
        statusText: isPartner ? "伴侣" : isActive ? "存续" : "已离婚",
        divorceDate,
        divorceDateLunar,
        divorceText:
          r.relationType === RelationType.DIVORCED && (divorceDate || divorceDateLunar)
            ? formatDateWithLunar(divorceDate, { compact: true, lunarText: divorceDateLunar })
            : "",
      };
    });
  });

  /** 仅「严格一夫一妻」族谱下，已有存续婚姻才阻止再新增 / 恢复存续婚姻 */
  const activeMarriageBlocked = computed(
    () => isMonogamy(marriagePolicy.value) && marriages.value.some((m) => m.isActive),
  );
  const activeSpouseNames = computed(() =>
    marriages.value.filter((m) => m.isActive).map((m) => m.spouseName).join("、"),
  );

  function canHaveActiveMarriage(memberId, excludeRelId = null) {
    return checkActiveMarriageAllowed(marriagePolicy.value, memberId, treeStore.relationships, excludeRelId).ok;
  }

  function moveMarriage(relId, direction) {
    const anchor = getAnchorMember();
    if (anchor) treeStore.moveSpouseRelationship(anchor.id, relId, direction);
  }

  /**
   * 新增一段婚姻 / 伴侣：新建对方成员并建立结合。
   * @param {object} f 表单 { name, gender, birthDate, deathDate, birthDateLunar, deathDateLunar, unionMode, marriageStatus, divorceDate, divorceDateLunar }
   * @returns {Promise<boolean>} 是否已新增（校验失败或用户取消为 false）
   */
  async function addMarriage(f) {
    const anchor = getAnchorMember();
    if (!anchor) return false;
    if (anchor.isSpouseMember) {
      ElMessage.warning("外来配偶不能新增婚姻 / 伴侣，请在家族成员上操作");
      return false;
    }
    const name = (f.name ?? "").trim();
    if (!name) {
      ElMessage.warning("请输入姓名");
      return false;
    }
    const relType = relationTypeOf(f.unionMode, f.marriageStatus);
    if (relType === RelationType.DIVORCED) {
      const issue = divorceDateIssue(f.divorceDate, [anchor, { name, birthDate: f.birthDate, deathDate: f.deathDate }]);
      if (issue) {
        ElMessage.error(issue);
        return false;
      }
    }
    if (relType === RelationType.SPOUSE && activeMarriageBlocked.value) {
      ElMessage.error(
        `「${anchor.name}」已有存续婚姻（${activeSpouseNames.value}），当前族谱只允许一段存续婚姻。请先将现有婚姻标为离婚，或在族谱设置中改为「多段婚姻并存」。`,
      );
      return false;
    }
    try {
      if (!f.birthDate) {
        await ElMessageBox.confirm(
          "未填写出生日期将影响称呼的推导精度，确定继续？",
          "出生日期未填写",
          { confirmButtonText: "继续", cancelButtonText: "去填写", type: "warning" },
        );
      }
    } catch {
      return false;
    }
    const birthDate = f.birthDate || null;
    const deathDate = f.deathDate || null;
    const spouse = treeStore.addMember({
      name,
      gender: f.gender ?? (anchor.gender === Gender.MALE ? Gender.FEMALE : Gender.MALE),
      birthDate,
      deathDate,
      birthDateLunar: birthDate ? f.birthDateLunar || "" : "",
      deathDateLunar: deathDate ? f.deathDateLunar || "" : "",
      isDeceased: !!deathDate,
      isSpouseMember: true,
    });
    const attrs = divorceAttrsOf(relType, f);
    Object.keys(attrs).forEach((k) => attrs[k] === undefined && delete attrs[k]);
    treeStore.addRelationship({
      memberId: anchor.id,
      relatedId: spouse.id,
      relationType: relType,
      ...(Object.keys(attrs).length ? { attrs } : {}),
    });
    ElMessage.success(relType === RelationType.PARTNER ? `已添加伴侣「${name}」` : `已添加配偶「${name}」`);
    return true;
  }

  /**
   * 修改一段婚姻 / 伴侣的关系本身：结合方式、婚姻状态、离婚日期。
   * 变为存续婚姻时检查双方的存续婚姻限制。
   * @param {number|string} relId
   * @param {{ unionMode, marriageStatus, divorceDate, divorceDateLunar }} f
   * @returns {boolean} 是否已保存
   */
  function updateMarriage(relId, f) {
    const anchor = getAnchorMember();
    const current = marriages.value.find((m) => m.id === relId);
    if (!anchor || !current) return false;
    const relType = relationTypeOf(f.unionMode, f.marriageStatus);
    if (relType === RelationType.SPOUSE && relType !== current.relationType) {
      if (!canHaveActiveMarriage(anchor.id, relId)) {
        ElMessage.error(`「${anchor.name}」已有存续婚姻，请先将其标为离婚后再恢复`);
        return false;
      }
      if (!canHaveActiveMarriage(current.spouseId, relId)) {
        ElMessage.error(`「${current.spouseName}」已有存续婚姻，不允许同时恢复此段婚姻`);
        return false;
      }
    }
    if (relType === RelationType.DIVORCED) {
      const spouse = treeStore.memberMap.get(current.spouseId);
      const issue = divorceDateIssue(f.divorceDate, [anchor, spouse]);
      if (issue) {
        ElMessage.error(issue);
        return false;
      }
    }
    treeStore.updateRelationship(relId, { relationType: relType, attrs: divorceAttrsOf(relType, f) });
    ElMessage.success("婚姻记录已更新");
    return true;
  }

  return {
    marriagePolicy,
    marriages,
    activeMarriageBlocked,
    activeSpouseNames,
    canHaveActiveMarriage,
    moveMarriage,
    addMarriage,
    updateMarriage,
  };
}
