import { ElMessage } from "element-plus";
import { computed, nextTick, reactive, ref, watch } from "vue";
import {
  CHILD_TYPES,
  RelationType,
  UNION_TYPES,
} from "../config/relationTypes";
import {
  attrsOf,
  findParentChildRelation,
  listUnionRelations,
  marriageOrdinalText,
  partnerIdOf,
} from "../domain/unionAttrs";
import { useTreeStore } from "../stores/treeStore";
import {
  AddRole,
  NEW_PARENT,
  ROLE_LABEL,
  UNKNOWN_PARENT,
  genderOfRole,
  isElderRole,
  otherParentRoleOf,
} from "./addRoles";
import { applyAddChild } from "./useAddChild";
import { useGraphWritePreview } from "./useGraphWritePreview";
import { useMarriageManager, UnionMode } from "./useMarriageManager";

export { AddRole, NEW_PARENT, UNKNOWN_PARENT } from "./addRoles";

const MODES = [
  { value: "child", label: "添加子女" },
  { value: "parent", label: "添加父母" },
  { value: "sibling", label: "添加兄弟姐妹" },
];

/**
 * 快速添加弹框：模式切换、上下文计算与提交逻辑。
 * 子女写入复用 applyAddChild；从家庭面板添加子女请用 useAddChild / AddChildDialog。
 */
export function useQuickAddDialog({ getAnchorMember, getInitialMode, getVisible, close }) {
  const treeStore = useTreeStore();
  const {
    marriagePolicy,
    marriages: existingMarriages,
    activeMarriageBlocked,
    activeSpouseNames,
    canHaveActiveMarriage,
  } = useMarriageManager({ getAnchorMember });
  const { notify, finish, previewThenCommit } = useGraphWritePreview({ treeStore, close });
  const formRef = ref(null);
  const selectedMode = ref(getInitialMode() || "child");

  const form = reactive({
    name: "",
    childType: AddRole.SON,
    parentType: AddRole.FATHER,
    siblingType: AddRole.YOUNGER_BROTHER,
    birthDate: "",
    deathDate: "",
    birthDateLunar: "",
    deathDateLunar: "",
    otherParentId: null,
    newParentName: "",
    newParentUnion: UnionMode.MARRIAGE,
    /** 添加父母：选中的已有成员 id，或 NEW_PARENT 新建 */
    parentPick: null,
  });

  const nameRule = [{ required: true, message: "请输入姓名", trigger: "blur" }];
  const rulesChild = { name: nameRule };
  const rulesParent = computed(() => ({
    ...(isExistingParentPick.value ? {} : { name: nameRule }),
    parentType: [{ required: true, message: "请选择称谓", trigger: "change" }],
  }));
  const rulesSibling = {
    name: [{ required: true, message: "请输入姓名", trigger: "blur" }],
    siblingType: [{ required: true, message: "请选择称谓", trigger: "change" }],
  };

  const visibleModes = computed(() =>
    getAnchorMember()?.isSpouseMember
      ? MODES.filter((m) => m.value === "child")
      : MODES,
  );

  const existingChildren = computed(() => {
    const anchor = getAnchorMember();
    if (!anchor) return [];
    const anchorId = anchor.id;
    const directIds = new Set(
      treeStore.relationships
        .filter((r) => CHILD_TYPES.has(r.relationType) && r.memberId === anchorId)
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
          .filter((r) => CHILD_TYPES.has(r.relationType) && r.memberId === spouseId)
          .forEach((r) => directIds.add(r.relatedId));
      }
    }
    return [...directIds].map((id) => treeStore.memberMap.get(id)).filter(Boolean);
  });

  /**
   * 某成员已有的指定性别父/母 id（含养父母）：
   * 先看直接的亲子边，再看亲子边上 attrs.otherParentId 指向的另一方（外来配偶只记在这里）
   */
  function findParentId(childId, gender) {
    const links = treeStore.relationships.filter(
      (r) => r.relatedId === childId && CHILD_TYPES.has(r.relationType),
    );
    for (const r of links) {
      if (treeStore.memberMap.get(r.memberId)?.gender === gender) return r.memberId;
    }
    for (const r of links) {
      const oid = attrsOf(r).otherParentId;
      if (oid != null && treeStore.memberMap.get(oid)?.gender === gender) return oid;
    }
    return null;
  }

  function getExistingParentId(role) {
    const anchor = getAnchorMember();
    return anchor ? findParentId(anchor.id, genderOfRole(role)) : null;
  }

  const alreadyHasFather = computed(() => getExistingParentId(AddRole.FATHER) != null);
  const alreadyHasMother = computed(() => getExistingParentId(AddRole.MOTHER) != null);
  const parentBothExist = computed(() => alreadyHasFather.value && alreadyHasMother.value);
  const canAddSibling = computed(() => alreadyHasFather.value || alreadyHasMother.value);

  const existingCoParent = computed(() => {
    if (!form.parentType) return null;
    const id = getExistingParentId(otherParentRoleOf(form.parentType));
    return id != null ? treeStore.memberMap.get(id) ?? null : null;
  });

  const parentCandidates = computed(() => {
    const anchor = getAnchorMember();
    const coParent = existingCoParent.value;
    if (!anchor || !coParent) return [];
    const gender = genderOfRole(form.parentType);
    let marriageNum = 0;
    return listUnionRelations(coParent.id, treeStore.relationships, UNION_TYPES)
      .map((r) => {
        const isPartner = r.relationType === RelationType.PARTNER;
        const ordinal = isPartner
          ? "伴侣"
          : `${marriageOrdinalText(++marriageNum)}${r.relationType === RelationType.DIVORCED ? "·离" : ""}`;
        const m = treeStore.memberMap.get(partnerIdOf(r, coParent.id));
        return m ? { id: m.id, name: m.name, gender: m.gender, label: `${m.name}（${ordinal}）` } : null;
      })
      .filter((c) => c && c.id !== anchor.id && (c.gender ?? gender) === gender);
  });

  const isExistingParentPick = computed(
    () => selectedMode.value === "parent" && form.parentPick != null && form.parentPick !== NEW_PARENT,
  );

  function defaultParentPick() {
    const list = parentCandidates.value;
    if (list.length === 1) return list[0].id;
    return list.length ? null : NEW_PARENT;
  }

  const otherParentOptions = computed(() => existingMarriages.value);
  const isNewOtherParent = computed(() => form.otherParentId === NEW_PARENT);
  const needSelectOtherParent = computed(() => otherParentOptions.value.length > 1);

  const contextInfo = computed(() => {
    const anchor = getAnchorMember();
    if (!anchor) return null;
    if (selectedMode.value === "child") {
      if (!existingChildren.value.length) return null;
      return `已有子女：${existingChildren.value.map((m) => m.name).join("、")}`;
    }
    if (selectedMode.value === "parent") {
      const nameOf = (role) => treeStore.memberMap.get(getExistingParentId(role))?.name;
      const parts = [];
      if (alreadyHasFather.value) parts.push(`已有爸爸：${nameOf(AddRole.FATHER)}`);
      if (alreadyHasMother.value) parts.push(`已有妈妈：${nameOf(AddRole.MOTHER)}`);
      return parts.length ? parts.join("；") : null;
    }
    return null;
  });

  const dialogTitle = computed(() => {
    const anchor = getAnchorMember();
    if (!anchor) return "快速添加";
    return `快速添加 — ${anchor.name}`;
  });

  function initFormForMode(mode) {
    form.name = "";
    form.birthDate = "";
    form.deathDate = "";
    form.birthDateLunar = "";
    form.deathDateLunar = "";
    form.childType = AddRole.SON;
    form.siblingType = AddRole.YOUNGER_BROTHER;
    form.otherParentId =
      otherParentOptions.value.length === 1 ? otherParentOptions.value[0].spouseId : null;
    form.newParentName = "";
    form.newParentUnion = UnionMode.MARRIAGE;

    if (mode === "parent") {
      if (!alreadyHasFather.value) form.parentType = AddRole.FATHER;
      else if (!alreadyHasMother.value) form.parentType = AddRole.MOTHER;
      else form.parentType = null;
    } else {
      form.parentType = null;
    }
    form.parentPick = mode === "parent" ? defaultParentPick() : null;
    nextTick(() => formRef.value?.clearValidate?.());
  }

  // 同步执行：必须在赋值的当下完成，不能拖到提交流程中的微任务里
  watch(
    () => form.parentType,
    () => {
      if (selectedMode.value === "parent") form.parentPick = defaultParentPick();
    },
    { flush: "sync" },
  );

  function switchMode(mode) {
    selectedMode.value = mode;
    initFormForMode(mode);
  }

  function onModeTabClick(mode) {
    switchMode(mode);
  }

  watch(getVisible, (visible) => {
    if (!visible) return;
    let mode = getInitialMode() || "child";
    const anchor = getAnchorMember();
    if (anchor?.isSpouseMember && mode !== "child") {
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
    if (selectedMode.value === "parent" && form.parentType && !form.parentPick) {
      ElMessage.warning(
        `「${existingCoParent.value?.name ?? "另一方"}」有多段婚姻/伴侣，请选择是谁，或选「新建」`,
      );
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

    const birthDate = form.birthDate || null;
    const deathDate = form.deathDate || null;
    const payload = {
      anchor,
      anchorId: anchor.id,
      birthDate,
      deathDate,
      birthDateLunar: birthDate ? form.birthDateLunar || "" : "",
      deathDateLunar: deathDate ? form.deathDateLunar || "" : "",
      isDeceased: !!deathDate,
    };

    await previewThenCommit({
      run: () => runSubmit(payload),
      birthDate,
      warnMissingBirth: !isExistingParentPick.value,
    });
  }

  function runSubmit(payload) {
    if (selectedMode.value === "child") {
      applyAddChild({
        treeStore,
        anchor: payload.anchor,
        form,
        existingMarriages: existingMarriages.value,
        notify,
        finish,
      });
    } else if (selectedMode.value === "parent") {
      submitParent(payload);
    } else if (selectedMode.value === "sibling") {
      submitSibling(payload);
    }
  }

  function linkParent(parentId, childId, coParentId, relationType = RelationType.CHILD) {
    if (!treeStore.memberMap.get(parentId)?.isSpouseMember) {
      treeStore.addRelationship({
        memberId: parentId,
        relatedId: childId,
        relationType,
        attrs: { otherParentId: coParentId },
      });
    }
    const rel = findParentChildRelation(coParentId, childId, treeStore.relationships);
    if (rel) treeStore.updateRelationship(rel.id, { attrs: { otherParentId: parentId } });
  }

  function attachFullSiblings(coParentId, parentId, anchorId) {
    const unions = listUnionRelations(coParentId, treeStore.relationships, UNION_TYPES);
    if (unions.length !== 1 || partnerIdOf(unions[0], coParentId) !== parentId) return;
    const gender = treeStore.memberMap.get(parentId)?.gender;
    const candidates = treeStore.relationships.filter(
      (r) =>
        CHILD_TYPES.has(r.relationType) &&
        r.memberId === coParentId &&
        r.relatedId !== anchorId &&
        !("otherParentId" in attrsOf(r)),
    );
    for (const r of candidates) {
      if (!treeStore.memberMap.get(r.relatedId)) continue;
      if (findParentId(r.relatedId, gender) != null) continue;
      linkParent(parentId, r.relatedId, coParentId, r.relationType);
    }
  }

  function submitParent({ anchorId, birthDate, deathDate, birthDateLunar, deathDateLunar, isDeceased }) {
    if (!form.parentType) {
      notify.error("请选择称谓");
      return;
    }
    if (form.parentType === AddRole.FATHER && alreadyHasFather.value) {
      notify.error("已有爸爸，无法重复添加");
      return;
    }
    if (form.parentType === AddRole.MOTHER && alreadyHasMother.value) {
      notify.error("已有妈妈，无法重复添加");
      return;
    }

    const label = ROLE_LABEL[form.parentType];
    const otherParentId = getExistingParentId(otherParentRoleOf(form.parentType));

    if (isExistingParentPick.value) {
      const picked = treeStore.memberMap.get(form.parentPick);
      if (!picked || otherParentId == null) {
        notify.error("所选成员不存在，请重新选择");
        return;
      }
      linkParent(picked.id, anchorId, otherParentId);
      attachFullSiblings(otherParentId, picked.id, anchorId);
      notify.success(`已将「${picked.name}」设为${label}`);
      finish();
      return;
    }

    const parent = treeStore.addMember({
      name: form.name,
      gender: genderOfRole(form.parentType),
      birthDate,
      deathDate,
      birthDateLunar,
      deathDateLunar,
      isDeceased,
    });

    if (otherParentId == null) {
      treeStore.addRelationship({
        memberId: parent.id,
        relatedId: anchorId,
        relationType: RelationType.CHILD,
      });
    } else {
      linkParent(parent.id, anchorId, otherParentId);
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
        notify.warning(
          `「${otherName}」已有存续婚姻，与新添加的父/母已标为离婚，可在「管理婚姻」中再调整`,
        );
      }
      attachFullSiblings(otherParentId, parent.id, anchorId);
    }

    notify.success(`已添加${label}「${form.name}」`);
    finish();
  }

  function submitSibling({ anchorId, birthDate, deathDate, birthDateLunar, deathDateLunar, isDeceased }) {
    if (!form.siblingType) {
      notify.error("请选择称谓");
      return;
    }
    if (!canAddSibling.value) return;
    const sibling = treeStore.addMember({
      name: form.name,
      gender: genderOfRole(form.siblingType),
      birthDate,
      deathDate,
      birthDateLunar,
      deathDateLunar,
      isDeceased,
    });
    treeStore.addRelationship({
      memberId: anchorId,
      relatedId: sibling.id,
      relationType: RelationType.SIBLING,
      attrs: { elderId: isElderRole(form.siblingType) ? sibling.id : anchorId },
    });
    notify.success(`已添加${ROLE_LABEL[form.siblingType]}「${form.name}」`);
    finish();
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
    alreadyHasFather,
    alreadyHasMother,
    parentBothExist,
    canAddSibling,
    existingCoParent,
    parentCandidates,
    isExistingParentPick,
    existingMarriages,
    activeMarriageBlocked,
    activeSpouseNames,
    marriagePolicy,
    otherParentOptions,
    needSelectOtherParent,
    isNewOtherParent,
    contextInfo,
    dialogTitle,
    switchMode,
    onModeTabClick,
    onClosed,
    handleSubmit,
  };
}
