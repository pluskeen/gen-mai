import { ElMessage, ElMessageBox } from "element-plus";
import { computed, nextTick, reactive, ref, watch } from "vue";
import {
  ACTIVE_SPOUSE_TYPES,
  Gender,
  PARENT_FIRST_TYPES,
  RelationType,
  SPOUSE_TYPES,
} from "../config/relationTypes";
import { findParentChildRelation, listUnionRelations, partnerIdOf } from "../domain/unionAttrs";
import { useTreeStore } from "../stores/treeStore";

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
    otherParentId: null,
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
            SPOUSE_TYPES.has(r.relationType) &&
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
    return listUnionRelations(anchor.id, treeStore.relationships, SPOUSE_TYPES)
      .map((r) => {
        const spouseId = partnerIdOf(r, anchor.id);
        const spouse = treeStore.memberMap.get(spouseId);
        return {
          id: r.id,
          spouseId,
          spouseName: spouse?.name ?? "未知",
          spouseBirthDate: spouse?.birthDate ?? null,
          relationType: r.relationType,
          isActive: ACTIVE_SPOUSE_TYPES.has(r.relationType),
        };
      });
  });

  const hasActiveMarriage = computed(() => existingMarriages.value.some((m) => m.isActive));
  const activeSpouseNames = computed(() =>
    existingMarriages.value
      .filter((m) => m.isActive)
      .map((m) => m.spouseName)
      .join("、"),
  );
  const otherParentOptions = computed(() => existingMarriages.value);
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

  function hasActiveMarriageFor(memberId, excludeRelId = null) {
    return treeStore.relationships.some(
      (r) =>
        r.id !== excludeRelId &&
        ACTIVE_SPOUSE_TYPES.has(r.relationType) &&
        (r.memberId === memberId || r.relatedId === memberId),
    );
  }

  function toggleMarriageStatus(m) {
    const anchor = getAnchorMember();
    if (m.isActive) {
      treeStore.updateRelationship(m.id, { relationType: RelationType.DIVORCED });
      return;
    }
    if (hasActiveMarriageFor(anchor.id, m.id)) {
      ElMessage.error(
        `「${anchor.name}」已有存续婚姻，请先在「调整关系」中处理后再恢复`,
      );
      return;
    }
    if (hasActiveMarriageFor(m.spouseId, m.id)) {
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
    form.otherParentId =
      otherParentOptions.value.length === 1 ? otherParentOptions.value[0].spouseId : null;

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
      ElMessage.warning("该成员有多段婚姻，请选择此子女属于哪段婚姻的另一方父/母");
      return;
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

    if (isExternalAnchor) {
      const partnerId =
        form.otherParentId ||
        existingMarriages.value.find((m) => m.isActive)?.spouseId ||
        existingMarriages.value[0]?.spouseId;
      if (!partnerId) {
        ElMessage.error("该外来配偶尚未关联主线成员，请先在「调整关系」中添加配偶关系");
        treeStore.deleteMember(child.id);
        return;
      }
      treeStore.addRelationship({
        memberId: partnerId,
        relatedId: child.id,
        relationType: form.childType,
        attrs: { otherParentId: anchorId },
      });
      const existingIds = anchor.biologicalChildIds ?? [];
      if (!existingIds.includes(child.id)) {
        treeStore.updateMember(anchorId, {
          biologicalChildIds: [...existingIds, child.id],
        });
      }
    } else {
      treeStore.addRelationship({
        memberId: anchorId,
        relatedId: child.id,
        relationType: form.childType,
        ...(form.otherParentId ? { attrs: { otherParentId: form.otherParentId } } : {}),
      });
      if (form.otherParentId) {
        const otherParent = treeStore.memberMap.get(form.otherParentId);
        if (otherParent?.isSpouseMember) {
          const existingIds = otherParent.biologicalChildIds ?? [];
          if (!existingIds.includes(child.id)) {
            treeStore.updateMember(form.otherParentId, {
              biologicalChildIds: [...existingIds, child.id],
            });
          }
        } else {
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
            memberId: form.otherParentId,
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
      const spouseRelType = hasActiveMarriageFor(otherParentId)
        ? RelationType.DIVORCED
        : RelationType.SPOUSE;
      treeStore.addRelationship({
        memberId: otherParentId,
        relatedId: parent.id,
        relationType: spouseRelType,
      });
      if (spouseRelType === RelationType.DIVORCED) {
        const otherName = treeStore.memberMap.get(otherParentId)?.name ?? "对方";
        ElMessage.warning(
          `「${otherName}」已有存续婚姻，与新添加的父/母已标为离婚，可在「调整关系」中再调整`,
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
    if (form.marriageStatus === "active" && hasActiveMarriage.value) {
      ElMessage.error(
        `「${anchor.name}」已有存续婚姻（${activeSpouseNames.value}），只允许一段存续婚姻。请先在「调整关系」中将现有婚姻标为离婚。`,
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
    const relType =
      form.marriageStatus === "divorced" ? RelationType.DIVORCED : RelationType.SPOUSE;
    treeStore.addRelationship({
      memberId: anchorId,
      relatedId: spouse.id,
      relationType: relType,
    });
    ElMessage.success(`已添加配偶「${form.name}」`);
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
    activeSpouseNames,
    otherParentOptions,
    needSelectOtherParent,
    contextInfo,
    dialogTitle,
    toggleMarriageStatus,
    switchMode,
    onModeTabClick,
    onClosed,
    handleSubmit,
  };
}
