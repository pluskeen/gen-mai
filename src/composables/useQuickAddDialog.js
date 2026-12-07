import { ElMessage, ElMessageBox } from "element-plus";
import { computed, nextTick, reactive, ref, watch } from "vue";
import {
  ACTIVE_SPOUSE_TYPES,
  Gender,
  PARENT_FIRST_TYPES,
  RelationType,
  UNION_TYPES,
} from "../config/relationTypes";
import { checkActiveMarriageAllowed, isMonogamy } from "../domain/marriageRules";
import {
  findParentChildRelation,
  listUnionRelations,
  marriageKindLabel,
  marriageKindOptions,
  partnerIdOf,
} from "../domain/unionAttrs";
import { useTreeListStore } from "../stores/treeListStore";
import { useTreeStore } from "../stores/treeStore";

/** 子女「另一方」选项：明确不详（如私生子、生母不明） */
export const UNKNOWN_PARENT = "__unknown__";
/** 子女「另一方」选项：当场新建一位外来配偶 / 伴侣作为另一方 */
export const NEW_PARENT = "__new__";

/** 结合方式：婚姻 / 非婚伴侣 */
const UnionMode = { MARRIAGE: "marriage", PARTNER: "partner" };

const MODES = [
  { value: "child", label: "添加子女" },
  { value: "parent", label: "添加父母" },
  { value: "sibling", label: "添加兄弟姐妹" },
  { value: "spouse", label: "编辑配偶" },
];

/**
 * 快速添加弹框：模式切换、上下文计算与提交逻辑。
 * @param {import('vue').ToRefs | object} options
 * @param {() => object|null} options.getAnchorMember
 * @param {() => string} options.getInitialMode
 * @param {() => boolean} options.getVisible
 * @param {(v: boolean) => void} options.close
 */
export function useQuickAddDialog({ getAnchorMember, getInitialMode, getVisible, close }) {
  const treeStore = useTreeStore();
  const treeListStore = useTreeListStore();
  const marriagePolicy = computed(() => treeListStore.activeMarriagePolicy);
  const formRef = ref(null);
  const selectedMode = ref(getInitialMode() || "child");

  const form = reactive({
    name: "",
    childType: RelationType.SON,
    parentType: RelationType.FATHER,
    siblingType: RelationType.YOUNGER_BROTHER,
    gender: Gender.FEMALE,
    birthDate: "",
    deathDate: "",
    birthDateLunar: "",
    deathDateLunar: "",
    marriageStatus: "active",
    unionMode: UnionMode.MARRIAGE,
    marriageKind: "auto",
    otherParentId: null,
    newParentName: "",
    newParentUnion: UnionMode.MARRIAGE,
    newParentKind: "auto",
  });

  const rulesChild = { name: [{ required: true, message: "请输入姓名", trigger: "blur" }] };
  const rulesParent = {
    name: [{ required: true, message: "请输入姓名", trigger: "blur" }],
    parentType: [{ required: true, message: "请选择称谓", trigger: "change" }],
  };
  const rulesSibling = {
    name: [{ required: true, message: "请输入姓名", trigger: "blur" }],
    siblingType: [{ required: true, message: "请选择称谓", trigger: "change" }],
  };
  const rulesSpouse = {
    name: [{ required: true, message: "请输入配偶姓名", trigger: "blur" }],
    gender: [{ required: true, message: "请选择性别", trigger: "change" }],
  };

  const visibleModes = computed(() =>
    getAnchorMember()?.isSpouseMember
      ? MODES.filter((m) => m.value === "child" || m.value === "spouse")
      : MODES,
  );

  const existingChildren = computed(() => {
    const anchor = getAnchorMember();
    if (!anchor) return [];
    const anchorId = anchor.id;
    const directIds = new Set(
      treeStore.relationships
        .filter((r) => PARENT_FIRST_TYPES.has(r.relationType) && r.memberId === anchorId)
        .map((r) => r.relatedId),
    );
    if (directIds.size === 0) {
      const spouseIds = treeStore.relationships
        .filter(
          (r) =>
            UNION_TYPES.has(r.relationType) &&
            (r.memberId === anchorId || r.relatedId === anchorId),
        )
        .map((r) => (r.memberId === anchorId ? r.relatedId : r.memberId));
      for (const spouseId of spouseIds) {
        treeStore.relationships
          .filter((r) => PARENT_FIRST_TYPES.has(r.relationType) && r.memberId === spouseId)
          .forEach((r) => directIds.add(r.relatedId));
      }
    }
    return [...directIds].map((id) => treeStore.memberMap.get(id)).filter(Boolean);
  });

  function hasDirectParent(type) {
    const anchor = getAnchorMember();
    if (!anchor) return false;
    const anchorId = anchor.id;
    const expectGender = type === RelationType.MOTHER ? Gender.FEMALE : Gender.MALE;
    return treeStore.relationships.some((r) => {
      if (r.memberId === anchorId && r.relationType === type) return true;
      if (r.relatedId === anchorId && PARENT_FIRST_TYPES.has(r.relationType)) {
        return treeStore.memberMap.get(r.memberId)?.gender === expectGender;
      }
      return false;
    });
  }

  function getExistingParentId(type) {
    const anchor = getAnchorMember();
    if (!anchor) return null;
    const anchorId = anchor.id;
    const expectGender = type === RelationType.MOTHER ? Gender.FEMALE : Gender.MALE;
    for (const r of treeStore.relationships) {
      if (r.memberId === anchorId && r.relationType === type) return r.relatedId;
      if (r.relatedId === anchorId && PARENT_FIRST_TYPES.has(r.relationType)) {
        const p = treeStore.memberMap.get(r.memberId);
        if (p?.gender === expectGender) return p.id;
      }
    }
    return null;
  }

  const alreadyHasFather = computed(() => hasDirectParent(RelationType.FATHER));
  const alreadyHasMother = computed(() => hasDirectParent(RelationType.MOTHER));
  const parentBothExist = computed(() => alreadyHasFather.value && alreadyHasMother.value);
  const canAddSibling = computed(() => alreadyHasFather.value || alreadyHasMother.value);

  const existingMarriages = computed(() => {
    const anchor = getAnchorMember();
    if (!anchor) return [];
    return listUnionRelations(anchor.id, treeStore.relationships, UNION_TYPES)
      .map((r) => {
        const spouseId = partnerIdOf(r, anchor.id);
        const spouse = treeStore.memberMap.get(spouseId);
        const isPartner = r.relationType === RelationType.PARTNER;
        const statusText = isPartner
          ? "伴侣"
          : ACTIVE_SPOUSE_TYPES.has(r.relationType)
            ? "存续"
            : "已离婚";
        return {
          id: r.id,
          spouseId,
          spouseName: spouse?.name ?? "未知",
          spouseBirthDate: spouse?.birthDate ?? null,
          relationType: r.relationType,
          isPartner,
          kindLabel: isPartner ? "" : marriageKindLabel(r, spouse?.gender),
          statusText,
          isActive: ACTIVE_SPOUSE_TYPES.has(r.relationType),
        };
      });
  });

  const hasActiveMarriage = computed(() => existingMarriages.value.some((m) => m.isActive));
  /** 仅「严格一夫一妻」族谱下，已有存续婚姻才阻止再添加存续婚姻 */
  const activeMarriageBlocked = computed(
    () => isMonogamy(marriagePolicy.value) && hasActiveMarriage.value,
  );
  const spouseKindOptions = computed(() => marriageKindOptions(form.gender));
  const activeSpouseNames = computed(() =>
    existingMarriages.value
      .filter((m) => m.isActive)
      .map((m) => m.spouseName)
      .join("、"),
  );
  const otherParentOptions = computed(() => existingMarriages.value);
  const isNewOtherParent = computed(() => form.otherParentId === NEW_PARENT);
  /** 新建另一方的性别：与锚点相反（锚点性别未知时按女性） */
  const newParentGender = computed(() =>
    getAnchorMember()?.gender === Gender.FEMALE ? Gender.MALE : Gender.FEMALE,
  );
  const newParentKindOptions = computed(() => marriageKindOptions(newParentGender.value));
  const needSelectOtherParent = computed(() => otherParentOptions.value.length > 1);

  const contextInfo = computed(() => {
    const anchor = getAnchorMember();
    if (!anchor) return null;
    if (selectedMode.value === "child") {
      if (!existingChildren.value.length) return null;
      return `已有子女：${existingChildren.value.map((m) => m.name).join("、")}`;
    }
    if (selectedMode.value === "parent") {
      const parts = [];
      if (alreadyHasFather.value) parts.push("已有爸爸");
      if (alreadyHasMother.value) parts.push("已有妈妈");
      return parts.length ? parts.join("、") : null;
    }
    return null;
  });

  const dialogTitle = computed(() => {
    const anchor = getAnchorMember();
    if (!anchor) return "快速添加";
    return `快速添加 — ${anchor.name}`;
  });

  function canHaveActiveMarriage(memberId, excludeRelId = null) {
    return checkActiveMarriageAllowed(marriagePolicy.value, memberId, treeStore.relationships, excludeRelId).ok;
  }

  function toggleMarriageStatus(m) {
    const anchor = getAnchorMember();
    if (m.isPartner) return;
    if (m.isActive) {
      treeStore.updateRelationship(m.id, { relationType: RelationType.DIVORCED });
      return;
    }
    if (!canHaveActiveMarriage(anchor.id, m.id)) {
      ElMessage.error(
        `「${anchor.name}」已有存续婚姻，请先在「婚姻与关系」中处理后再恢复`,
      );
      return;
    }
    if (!canHaveActiveMarriage(m.spouseId, m.id)) {
      ElMessage.error(`「${m.spouseName}」已有存续婚姻，不允许同时恢复此段婚姻`);
      return;
    }
    treeStore.updateRelationship(m.id, { relationType: RelationType.SPOUSE });
  }

  function initFormForMode(mode) {
    const anchor = getAnchorMember();
    form.name = "";
    form.birthDate = "";
    form.deathDate = "";
    form.birthDateLunar = "";
    form.deathDateLunar = "";
    form.childType = RelationType.SON;
    form.siblingType = RelationType.YOUNGER_BROTHER;
    form.gender = anchor?.gender === Gender.MALE ? Gender.FEMALE : Gender.MALE;
    form.marriageStatus = "active";
    form.unionMode = UnionMode.MARRIAGE;
    form.marriageKind = "auto";
    form.otherParentId =
      otherParentOptions.value.length === 1 ? otherParentOptions.value[0].spouseId : null;
    form.newParentName = "";
    form.newParentUnion = UnionMode.MARRIAGE;
    form.newParentKind = "auto";

    if (mode === "parent") {
      if (!alreadyHasFather.value) form.parentType = RelationType.FATHER;
      else if (!alreadyHasMother.value) form.parentType = RelationType.MOTHER;
      else form.parentType = null;
    } else {
      form.parentType = null;
    }
    nextTick(() => formRef.value?.clearValidate?.());
  }

  function switchMode(mode) {
    selectedMode.value = mode;
    initFormForMode(mode);
  }

  function onModeTabClick(mode) {
    if (mode === "sibling" && !canAddSibling.value) {
      ElMessage.warning("请先添加父母，才能添加兄弟姐妹");
      switchMode("parent");
      return;
    }
    switchMode(mode);
  }

  watch(getVisible, (visible) => {
    if (!visible) return;
    let mode = getInitialMode() || "child";
    if (mode === "sibling" && !canAddSibling.value) {
      ElMessage.warning("请先添加父母，才能添加兄弟姐妹");
      mode = "parent";
    }
    const anchor = getAnchorMember();
    if (anchor?.isSpouseMember && mode !== "child" && mode !== "spouse") {
      mode = "child";
    }
    selectedMode.value = mode;
    initFormForMode(mode);
  });

  function onClosed() {
    initFormForMode("child");
  }

  async function handleSubmit() {
    const anchor = getAnchorMember();
    if (!anchor) {
      ElMessage.warning("未选择关联成员");
      return;
    }
    if (formRef.value) {
      try {
        await formRef.value.validate();
      } catch {
        return;
      }
    }
    if (
      selectedMode.value === "child" &&
      needSelectOtherParent.value &&
      !form.otherParentId
    ) {
      ElMessage.warning("该成员有多段婚姻/伴侣，请选择此子女的另一方父/母（或选「不详」）");
      return;
    }
    if (selectedMode.value === "child" && isNewOtherParent.value) {
      if (!form.newParentName.trim()) {
        ElMessage.warning("请输入新建另一方的姓名");
        return;
      }
      if (form.newParentUnion === UnionMode.MARRIAGE && activeMarriageBlocked.value) {
        ElMessage.error(
          `「${anchor.name}」已有存续婚姻（${activeSpouseNames.value}），当前族谱只允许一段存续婚姻。可改选「非婚伴侣」，或先处理现有婚姻。`,
        );
        return;
      }
    }

    try {
      if (!form.birthDate) {
        await ElMessageBox.confirm(
          "未填写出生日期将影响称呼的推导精度，确定继续？",
          "出生日期未填写",
          { confirmButtonText: "继续", cancelButtonText: "去填写", type: "warning" },
        );
      }

      const anchorId = anchor.id;
      const isDeceased = !!form.deathDate;
      const birthDate = form.birthDate || null;
      const deathDate = form.deathDate || null;
      const birthDateLunar = birthDate ? (form.birthDateLunar || "") : "";
      const deathDateLunar = deathDate ? (form.deathDateLunar || "") : "";
      const datePayload = { birthDate, deathDate, birthDateLunar, deathDateLunar, isDeceased };

      if (selectedMode.value === "child") {
        await submitChild({ anchor, anchorId, ...datePayload });
      } else if (selectedMode.value === "parent") {
        await submitParent({ anchorId, ...datePayload });
      } else if (selectedMode.value === "sibling") {
        await submitSibling({ anchorId, ...datePayload });
      } else if (selectedMode.value === "spouse") {
        await submitSpouse({ anchor, anchorId, ...datePayload });
      }
    } catch (err) {
      if (err !== "cancel") ElMessage.error("添加失败");
    }
  }

  async function submitChild({ anchor, anchorId, birthDate, deathDate, birthDateLunar, deathDateLunar, isDeceased }) {
    const childGender =
      form.childType === RelationType.SON || form.childType === RelationType.ADOPTED_SON
        ? Gender.MALE
        : Gender.FEMALE;
    const child = treeStore.addMember({
      name: form.name,
      gender: childGender,
      birthDate,
      deathDate,
      birthDateLunar,
      deathDateLunar,
      isDeceased,
    });
    const isExternalAnchor = !!anchor.isSpouseMember;
    if (!isExternalAnchor && isNewOtherParent.value) {
      form.otherParentId = createOtherParent(anchorId);
    }

    if (isExternalAnchor) {
      const partnerId =
        (form.otherParentId !== UNKNOWN_PARENT && form.otherParentId) ||
        existingMarriages.value.find((m) => m.isActive)?.spouseId ||
        existingMarriages.value[0]?.spouseId;
      if (!partnerId) {
        ElMessage.error("该外来配偶没有关联的主线成员（数据不完整），无法为其添加子女；请先删除后，从主线成员处重新「添加配偶」");
        treeStore.deleteMember(child.id);
        return;
      }
      treeStore.addRelationship({
        memberId: partnerId,
        relatedId: child.id,
        relationType: form.childType,
        attrs: { otherParentId: anchorId },
      });
    } else {
      const otherUnknown = form.otherParentId === UNKNOWN_PARENT;
      const otherParentId = otherUnknown ? null : form.otherParentId;
      treeStore.addRelationship({
        memberId: anchorId,
        relatedId: child.id,
        relationType: form.childType,
        ...(otherUnknown
          ? { attrs: { otherParentId: null } }
          : otherParentId
            ? { attrs: { otherParentId } }
            : {}),
      });
      if (otherParentId) {
        const otherParent = treeStore.memberMap.get(otherParentId);
        // 外来配偶不写镜像边：亲子边上的 attrs.otherParentId 已足以表达
        if (!otherParent?.isSpouseMember) {
          const isAdopted =
            form.childType === RelationType.ADOPTED_SON ||
            form.childType === RelationType.ADOPTED_DAUGHTER;
          const otherRelType = isAdopted
            ? otherParent?.gender === Gender.FEMALE
              ? RelationType.ADOPTED_DAUGHTER
              : RelationType.ADOPTED_SON
            : otherParent?.gender === Gender.FEMALE
              ? RelationType.DAUGHTER
              : RelationType.SON;
          treeStore.addRelationship({
            memberId: otherParentId,
            relatedId: child.id,
            relationType: otherRelType,
            attrs: { otherParentId: anchorId },
          });
        }
      }
    }
    const label = {
      [RelationType.SON]: "儿子",
      [RelationType.DAUGHTER]: "女儿",
      [RelationType.ADOPTED_SON]: "养子",
      [RelationType.ADOPTED_DAUGHTER]: "养女",
    }[form.childType];
    ElMessage.success(`已添加${label}「${form.name}」`);
    close(false);
  }

  /** 已有父/母到子女的边尚未标注另一方时，补记为新添加的父/母 */
  function linkOtherParent(parentId, childId, otherParentId) {
    const rel = findParentChildRelation(parentId, childId, treeStore.relationships);
    if (rel && rel.attrs?.otherParentId == null) {
      treeStore.updateRelationship(rel.id, { attrs: { otherParentId } });
    }
  }

  /** 新建外来配偶 / 伴侣并与锚点建立结合，返回其 id（用作子女的另一方） */
  function createOtherParent(anchorId) {
    const isPartner = form.newParentUnion === UnionMode.PARTNER;
    const other = treeStore.addMember({
      name: form.newParentName.trim(),
      gender: newParentGender.value,
      isSpouseMember: true,
    });
    treeStore.addRelationship({
      memberId: anchorId,
      relatedId: other.id,
      relationType: isPartner ? RelationType.PARTNER : RelationType.SPOUSE,
      ...(!isPartner && form.newParentKind !== "auto" ? { attrs: { kind: form.newParentKind } } : {}),
    });
    return other.id;
  }

  async function submitParent({ anchorId, birthDate, deathDate, birthDateLunar, deathDateLunar, isDeceased }) {
    if (!form.parentType) {
      ElMessage.warning("请选择称谓");
      return;
    }
    if (form.parentType === RelationType.FATHER && alreadyHasFather.value) {
      ElMessage.warning("已有爸爸，无法重复添加");
      return;
    }
    if (form.parentType === RelationType.MOTHER && alreadyHasMother.value) {
      ElMessage.warning("已有妈妈，无法重复添加");
      return;
    }

    const parentGender = form.parentType === RelationType.FATHER ? Gender.MALE : Gender.FEMALE;
    const parent = treeStore.addMember({
      name: form.name,
      gender: parentGender,
      birthDate,
      deathDate,
      birthDateLunar,
      deathDateLunar,
      isDeceased,
    });
    const otherParentType =
      form.parentType === RelationType.FATHER ? RelationType.MOTHER : RelationType.FATHER;
    const otherParentId = getExistingParentId(otherParentType);
    treeStore.addRelationship({
      memberId: anchorId,
      relatedId: parent.id,
      relationType: form.parentType,
      ...(otherParentId ? { attrs: { otherParentId } } : {}),
    });

    if (otherParentId) {
      linkOtherParent(otherParentId, anchorId, parent.id);
      const spouseRelType = canHaveActiveMarriage(otherParentId)
        ? RelationType.SPOUSE
        : RelationType.DIVORCED;
      treeStore.addRelationship({
        memberId: otherParentId,
        relatedId: parent.id,
        relationType: spouseRelType,
      });
      if (spouseRelType === RelationType.DIVORCED) {
        const otherName = treeStore.memberMap.get(otherParentId)?.name ?? "对方";
        ElMessage.warning(
          `「${otherName}」已有存续婚姻，与新添加的父/母已标为离婚，可在「婚姻与关系」中再调整`,
        );
      }
      const siblingIds = new Set();
      for (const r of treeStore.relationships) {
        if (!PARENT_FIRST_TYPES.has(r.relationType)) continue;
        if (r.memberId === otherParentId && r.relatedId !== anchorId) siblingIds.add(r.relatedId);
        if (r.relatedId !== anchorId && r.memberId !== otherParentId) {
          if (r.relatedId === otherParentId) siblingIds.add(r.memberId);
        }
      }
      for (const siblingId of siblingIds) {
        const sibling = treeStore.memberMap.get(siblingId);
        if (!sibling) continue;
        const sibRelType =
          sibling.gender === Gender.FEMALE ? RelationType.DAUGHTER : RelationType.SON;
        treeStore.addRelationship({
          memberId: parent.id,
          relatedId: siblingId,
          relationType: sibRelType,
          attrs: { otherParentId },
        });
        linkOtherParent(otherParentId, siblingId, parent.id);
      }
    }

    ElMessage.success(
      `已添加${form.parentType === RelationType.FATHER ? "爸爸" : "妈妈"}「${form.name}」`,
    );
    close(false);
  }

  async function submitSibling({ anchorId, birthDate, deathDate, birthDateLunar, deathDateLunar, isDeceased }) {
    if (!form.siblingType) {
      ElMessage.warning("请选择称谓");
      return;
    }
    if (!alreadyHasFather.value && !alreadyHasMother.value) {
      ElMessage.error("请先为当前成员添加父母，兄弟姐妹才会出现在族谱树中");
      return;
    }
    const isMaleSibling =
      form.siblingType === RelationType.ELDER_BROTHER ||
      form.siblingType === RelationType.YOUNGER_BROTHER;
    const sibling = treeStore.addMember({
      name: form.name,
      gender: isMaleSibling ? Gender.MALE : Gender.FEMALE,
      birthDate,
      deathDate,
      birthDateLunar,
      deathDateLunar,
      isDeceased,
    });
    treeStore.addRelationship({
      memberId: anchorId,
      relatedId: sibling.id,
      relationType: form.siblingType,
    });
    const sibLabel = {
      [RelationType.ELDER_BROTHER]: "哥哥",
      [RelationType.YOUNGER_BROTHER]: "弟弟",
      [RelationType.ELDER_SISTER]: "姐姐",
      [RelationType.YOUNGER_SISTER]: "妹妹",
    }[form.siblingType];
    ElMessage.success(`已添加${sibLabel}「${form.name}」`);
    close(false);
  }

  async function submitSpouse({ anchor, anchorId, birthDate, deathDate, birthDateLunar, deathDateLunar, isDeceased }) {
    const isPartner = form.unionMode === UnionMode.PARTNER;
    if (!isPartner && form.marriageStatus === "active" && activeMarriageBlocked.value) {
      ElMessage.error(
        `「${anchor.name}」已有存续婚姻（${activeSpouseNames.value}），当前族谱只允许一段存续婚姻。请先在「婚姻与关系」中将现有婚姻标为离婚，或在族谱设置中改为「多段婚姻并存」。`,
      );
      return;
    }
    const spouse = treeStore.addMember({
      name: form.name,
      gender: form.gender,
      birthDate,
      deathDate,
      birthDateLunar,
      deathDateLunar,
      isDeceased,
      isSpouseMember: true,
    });
    const relType = isPartner
      ? RelationType.PARTNER
      : form.marriageStatus === "divorced"
        ? RelationType.DIVORCED
        : RelationType.SPOUSE;
    treeStore.addRelationship({
      memberId: anchorId,
      relatedId: spouse.id,
      relationType: relType,
      ...(!isPartner && form.marriageKind !== "auto" ? { attrs: { kind: form.marriageKind } } : {}),
    });
    ElMessage.success(isPartner ? `已添加伴侣「${form.name}」` : `已添加配偶「${form.name}」`);
    close(false);
  }

  return {
    MODES,
    formRef,
    form,
    selectedMode,
    visibleModes,
    rulesChild,
    rulesParent,
    rulesSibling,
    rulesSpouse,
    alreadyHasFather,
    alreadyHasMother,
    parentBothExist,
    canAddSibling,
    existingMarriages,
    hasActiveMarriage,
    activeMarriageBlocked,
    activeSpouseNames,
    spouseKindOptions,
    marriagePolicy,
    otherParentOptions,
    needSelectOtherParent,
    isNewOtherParent,
    newParentKindOptions,
    contextInfo,
    dialogTitle,
    toggleMarriageStatus,
    switchMode,
    onModeTabClick,
    onClosed,
    handleSubmit,
  };
}
