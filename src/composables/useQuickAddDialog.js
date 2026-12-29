import { ElMessage } from "element-plus";
import { computed, nextTick, reactive, ref, watch } from "vue";
import {
  CHILD_TYPES,
  Gender,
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
  genderOfRole,
  otherParentRoleOf,
} from "../domain/addRoles";
import {
  Affil,
  buildAffiliationOptions,
  defaultAffiliation,
  partnerRoleOf,
} from "../domain/childAffiliation";
import { applyAddChild } from "./useAddChild";
import { useGraphWritePreview } from "./useGraphWritePreview";
import { useMarriageManager, UnionMode } from "./useMarriageManager";
import { canTransferMainline, planMainlineTransfer } from "../domain/clanModel";

export { AddRole, NEW_PARENT, UNKNOWN_PARENT } from "../domain/addRoles";
export { Affil, affilBornWith, affilAdoptedWith } from "../domain/childAffiliation";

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
    gender: Gender.MALE,
    affiliation: null,
    birthDate: "",
    deathDate: "",
    birthDateLunar: "",
    deathDateLunar: "",
    newParentName: "",
    newParentUnion: UnionMode.MARRIAGE,
    /** 添加父母：选中的已有成员 id，或 NEW_PARENT 新建 */
    parentPick: null,
    /** 添加第二位父母时，新建的这位是否本谱血脉：true=本谱族人（原父/母转外来配偶）| false=外来配偶 */
    newParentIsClan: false,
  });

  /** 添加父母：性别 → 爸爸 / 妈妈 */
  const parentRole = computed(() =>
    form.gender === Gender.FEMALE ? AddRole.MOTHER : AddRole.FATHER,
  );

  const nameRule = [{ required: true, message: "请输入姓名", trigger: "blur" }];
  const rulesChild = { name: nameRule };
  const rulesParent = computed(() => ({
    ...(isExistingParentPick.value ? {} : { name: nameRule }),
  }));
  const rulesSibling = {
    name: [{ required: true, message: "请输入姓名", trigger: "blur" }],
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
    if (selectedMode.value !== "parent" || parentBothExist.value) return null;
    const id = getExistingParentId(otherParentRoleOf(parentRole.value));
    return id != null ? treeStore.memberMap.get(id) ?? null : null;
  });

  /** 已有父/母已有配偶 / 伴侣时：可直接选其中一位，避免重复建人。
   *  单宗族模型下只列外来配偶，避免把另一段婚姻里的本谱族人误标为外来配偶。 */
  const parentCandidates = computed(() => {
    const anchor = getAnchorMember();
    const coParent = existingCoParent.value;
    if (!anchor || !coParent) return [];
    const gender = genderOfRole(parentRole.value);
    let marriageNum = 0;
    return listUnionRelations(coParent.id, treeStore.relationships, UNION_TYPES)
      .map((r) => {
        const isPartner = r.relationType === RelationType.PARTNER;
        const ordinal = isPartner
          ? "伴侣"
          : `${marriageOrdinalText(++marriageNum)}${r.relationType === RelationType.DIVORCED ? "·离" : ""}`;
        const m = treeStore.memberMap.get(partnerIdOf(r, coParent.id));
        if (!m || m.id === anchor.id) return null;
        if (!m.isSpouseMember) return null;
        return (m.gender ?? gender) === gender
          ? { id: m.id, name: m.name, gender: m.gender, label: `${m.name}（${ordinal}）` }
          : null;
      })
      .filter(Boolean);
  });

  const isExistingParentPick = computed(
    () => selectedMode.value === "parent" && form.parentPick != null && form.parentPick !== NEW_PARENT,
  );

  /** 新建第二位父母时会落成外来配偶（见 docs/clan-model.md） */
  const creatingExternalParent = computed(
    () =>
      selectedMode.value === "parent" &&
      form.parentPick === NEW_PARENT &&
      existingCoParent.value != null,
  );

  /** 原父/母尚无可迁移的本谱关系时，可把主线让给新建的另一位（见 docs/clan-model.md §2.5） */
  const canPickMainline = computed(() => {
    if (selectedMode.value !== "parent" || form.parentPick !== NEW_PARENT) return false;
    const coParent = existingCoParent.value;
    if (!coParent) return false;
    return canTransferMainline(coParent.id, treeStore.members, treeStore.relationships);
  });

  function defaultParentPick() {
    const list = parentCandidates.value;
    if (list.length === 1) return list[0].id;
    return list.length ? null : NEW_PARENT;
  }

  const partners = computed(() =>
    existingMarriages.value.map((m) => ({ id: m.spouseId, name: m.spouseName })),
  );
  const partnerRole = computed(() => partnerRoleOf(getAnchorMember()?.gender));
  const affiliationOptions = computed(() => {
    const anchor = getAnchorMember();
    return buildAffiliationOptions({
      partners: partners.value,
      partnerRole: partnerRole.value,
      allowUnknown: !anchor?.isSpouseMember,
      allowNew: !anchor?.isSpouseMember,
    });
  });
  const isNewOtherParent = computed(
    () =>
      form.affiliation === Affil.BORN_NEW || form.affiliation === Affil.ADOPTED_NEW,
  );
  const needSelectOtherParent = computed(() => partners.value.length !== 1);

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
    form.affiliation = defaultAffiliation({ partners: partners.value });
    form.newParentName = "";
    form.newParentUnion = UnionMode.MARRIAGE;
    form.newParentIsClan = false;

    if (mode === "parent") {
      // 缺哪边补哪边：无父优先男，已有父则女
      if (!alreadyHasFather.value) form.gender = Gender.MALE;
      else if (!alreadyHasMother.value) form.gender = Gender.FEMALE;
      else form.gender = Gender.MALE;
    } else {
      form.gender = Gender.MALE;
    }
    form.parentPick = mode === "parent" ? defaultParentPick() : null;
    nextTick(() => formRef.value?.clearValidate?.());
  }

  // 同步执行：必须在赋值的当下完成，不能拖到提交流程中的微任务里
  watch(
    () => form.gender,
    () => {
      form.newParentIsClan = false;
      if (selectedMode.value === "parent") form.parentPick = defaultParentPick();
    },
    { flush: "sync" },
  );

  // 切换父母来源（已有配偶 / 新建）时回到默认：新建的父母不是本谱血脉
  watch(
    () => form.parentPick,
    () => {
      form.newParentIsClan = false;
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
    if (
      selectedMode.value === "parent" &&
      parentCandidates.value.length > 0 &&
      form.parentPick == null
    ) {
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
    if (selectedMode.value === "child" && !form.affiliation) {
      ElMessage.warning(
        needSelectOtherParent.value
          ? "该成员有多段婚姻/伴侣，请选择此子女的归属（或选「不详」）"
          : "请选择子女归属",
      );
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
    const role = parentRole.value;
    if (role === AddRole.FATHER && alreadyHasFather.value) {
      notify.error("已有爸爸，无法重复添加");
      return;
    }
    if (role === AddRole.MOTHER && alreadyHasMother.value) {
      notify.error("已有妈妈，无法重复添加");
      return;
    }

    const label = ROLE_LABEL[role];
    const otherParentId = getExistingParentId(otherParentRoleOf(role));

    if (isExistingParentPick.value) {
      const picked = treeStore.memberMap.get(form.parentPick);
      if (!picked || otherParentId == null) {
        notify.error("所选成员不存在，请重新选择");
        return;
      }
      if (!picked.isSpouseMember) {
        notify.error("所选成员是本谱族人，不能直接作为另一位父/母；请选择外来配偶或新建");
        return;
      }
      linkParent(picked.id, anchorId, otherParentId);
      attachFullSiblings(otherParentId, picked.id, anchorId);
      notify.success(`已将「${picked.name}」设为${label}`);
      finish();
      return;
    }

    if (form.newParentIsClan && !canPickMainline.value) {
      notify.error("已有父/母名下还有本谱关系，不能把本谱血脉改为新建的这位");
      return;
    }

    const swapMainline =
      otherParentId != null && canPickMainline.value && form.newParentIsClan;

    const parent = treeStore.addMember({
      name: form.name,
      gender: genderOfRole(role),
      birthDate,
      deathDate,
      birthDateLunar,
      deathDateLunar,
      isDeceased,
      // 单宗族模型（docs/clan-model.md）：已有父/母时，再新建的另一位默认是外来配偶；
      // 若用户确认新建的这位是本谱血脉，则新建一方是本谱族人，原父/母转为外来配偶。
      isSpouseMember: otherParentId != null && !swapMainline,
    });

    if (otherParentId == null) {
      treeStore.addRelationship({
        memberId: parent.id,
        relatedId: anchorId,
        relationType: RelationType.CHILD,
      });
    } else if (swapMainline) {
      // 对调主线：原父/母名下亲子边改挂到新建的一方，并把另一方指向原父/母
      for (const plan of planMainlineTransfer(otherParentId, parent.id, treeStore.relationships)) {
        treeStore.updateRelationship(plan.relId, {
          memberId: plan.memberId,
          attrs: plan.attrs,
        });
      }
      treeStore.updateMember(otherParentId, { isSpouseMember: true });
      treeStore.addRelationship({
        memberId: parent.id,
        relatedId: otherParentId,
        relationType: RelationType.SPOUSE,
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
    if (!canAddSibling.value) return;
    const gender = form.gender === Gender.FEMALE ? Gender.FEMALE : Gender.MALE;
    const sibling = treeStore.addMember({
      name: form.name,
      gender,
      birthDate,
      deathDate,
      birthDateLunar,
      deathDateLunar,
      isDeceased,
    });
    // 双方都有生日 → 自动写 elderId；缺生日则不写，称谓长幼不定
    const anchorBirth = treeStore.memberMap.get(anchorId)?.birthDate || null;
    let elderId = null;
    if (birthDate && anchorBirth && birthDate !== anchorBirth) {
      elderId = birthDate < anchorBirth ? sibling.id : anchorId;
    }
    treeStore.addRelationship({
      memberId: anchorId,
      relatedId: sibling.id,
      relationType: RelationType.SIBLING,
      ...(elderId != null ? { attrs: { elderId } } : {}),
    });
    notify.success(`已添加${siblingLabel(gender, elderId, sibling.id)}「${form.name}」`);
    finish();
  }

  /** 有长幼用哥/弟/姐/妹；无则用兄弟/姐妹 */
  function siblingLabel(gender, elderId, siblingId) {
    const female = gender === Gender.FEMALE;
    if (elderId == null) return female ? "姐妹" : "兄弟";
    if (elderId === siblingId) return female ? "姐姐" : "哥哥";
    return female ? "妹妹" : "弟弟";
  }

  return {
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
    parentRole,
    canAddSibling,
    existingCoParent,
    parentCandidates,
    isExistingParentPick,
    creatingExternalParent,
    canPickMainline,
    existingMarriages,
    activeMarriageBlocked,
    activeSpouseNames,
    marriagePolicy,
    Gender,
    affiliationOptions,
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
