import { ElMessage } from "element-plus";
import { computed, nextTick, reactive, ref, watch } from "vue";
import { CHILD_TYPES, Gender, RelationType, UNION_TYPES } from "../config/relationTypes";
import { useTreeStore } from "../stores/treeStore";
import {
  Affil,
  buildAffiliationOptions,
  childTitleLabel,
  defaultAffiliation,
  parseAffiliation,
  partnerRoleOf,
} from "../domain/childAffiliation";
import { NEW_PARENT, UNKNOWN_PARENT } from "../domain/addRoles";
import { useGraphWritePreview } from "./useGraphWritePreview";
import { useMarriageManager, UnionMode } from "./useMarriageManager";

export { NEW_PARENT, UNKNOWN_PARENT } from "../domain/addRoles";
export { Affil, affilBornWith, affilAdoptedWith } from "../domain/childAffiliation";

/**
 * 写入一位子女（与表单 / 弹框无关的纯落库逻辑）。
 * 试跑与正式提交共用；不改写 form，新建另一方时用本地变量承接 id。
 * form：{ name, gender, affiliation, birthDate, …, newParentName, newParentUnion }
 */
export function applyAddChild({
  treeStore,
  anchor,
  form,
  existingMarriages,
  notify,
  finish,
}) {
  const { isAdopted, otherParentId: parsedOther, createNew } = parseAffiliation(form.affiliation);
  const childGender = form.gender === Gender.FEMALE ? Gender.FEMALE : Gender.MALE;
  const childRelType = isAdopted ? RelationType.ADOPTED_CHILD : RelationType.CHILD;
  const child = treeStore.addMember({
    name: form.name,
    gender: childGender,
    birthDate: form.birthDate || null,
    deathDate: form.deathDate || null,
    birthDateLunar: form.birthDate ? form.birthDateLunar || "" : "",
    deathDateLunar: form.deathDate ? form.deathDateLunar || "" : "",
    isDeceased: !!form.deathDate,
  });

  const isExternalAnchor = !!anchor.isSpouseMember;
  let chosenOther = resolveOtherParentId(parsedOther, existingMarriages, treeStore.memberMap);
  if (!isExternalAnchor && createNew) {
    chosenOther = createOtherParentMember(treeStore, anchor.id, form);
  }

  if (isExternalAnchor) {
    const partnerId =
      (chosenOther !== UNKNOWN_PARENT && chosenOther) ||
      existingMarriages.find((m) => m.isActive)?.spouseId ||
      existingMarriages[0]?.spouseId;
    if (!partnerId) {
      notify.error(
        "该外来配偶没有关联的主线成员（数据不完整），无法为其添加子女；请先删除后，从主线成员处重新「添加配偶」",
      );
      treeStore.deleteMember(child.id);
      return;
    }
    treeStore.addRelationship({
      memberId: partnerId,
      relatedId: child.id,
      relationType: childRelType,
      attrs: { otherParentId: anchor.id },
    });
  } else {
    const otherUnknown =
      form.affiliation === Affil.BORN_SINGLE ||
      form.affiliation === Affil.ADOPTED_SINGLE ||
      chosenOther === UNKNOWN_PARENT;
    const otherParentId = otherUnknown ? null : chosenOther;
    treeStore.addRelationship({
      memberId: anchor.id,
      relatedId: child.id,
      relationType: childRelType,
      ...(otherUnknown || otherParentId
        ? { attrs: { otherParentId: otherParentId ?? null } }
        : {}),
    });
    if (otherParentId) {
      const otherParent = treeStore.memberMap.get(otherParentId);
      // 外来配偶不写镜像边：亲子边上的 attrs.otherParentId 已足以表达
      if (!otherParent?.isSpouseMember) {
        treeStore.addRelationship({
          memberId: otherParentId,
          relatedId: child.id,
          relationType: childRelType,
          attrs: { otherParentId: anchor.id },
        });
      }
    }
  }

  notify.success(`已添加${childTitleLabel(childGender, isAdopted)}「${form.name}」`);
  finish();
}

/** affiliation 里 id 被拼成字符串后，还原成图谱里的原始 id */
function resolveOtherParentId(raw, marriages, memberMap) {
  if (raw == null || raw === NEW_PARENT || raw === UNKNOWN_PARENT) return raw;
  if (memberMap.has(raw)) return raw;
  const fromMarriage = (marriages ?? []).find((m) => String(m.spouseId) === String(raw));
  if (fromMarriage) return fromMarriage.spouseId;
  const asNum = Number(raw);
  if (raw !== "" && !Number.isNaN(asNum) && memberMap.has(asNum)) return asNum;
  return raw;
}

/** 新建外来配偶 / 伴侣并与锚点建立结合，返回其 id */
export function createOtherParentMember(treeStore, anchorId, form) {
  const isPartner = form.newParentUnion === UnionMode.PARTNER;
  const newParentGender =
    treeStore.memberMap.get(anchorId)?.gender === Gender.FEMALE ? Gender.MALE : Gender.FEMALE;
  const other = treeStore.addMember({
    name: form.newParentName.trim(),
    gender: newParentGender,
    isSpouseMember: true,
  });
  treeStore.addRelationship({
    memberId: anchorId,
    relatedId: other.id,
    relationType: isPartner ? RelationType.PARTNER : RelationType.SPOUSE,
  });
  return other.id;
}

/**
 * 添加子女弹框逻辑（管理婚姻的瘦入口与快速添加的子女页共用写入）。
 * @param {{ getAnchorMember: () => object|null, getVisible: () => boolean, close: (v:boolean)=>void, getPresetOtherParent?: () => string|number|null, getLockedOtherParent?: () => boolean }} options
 * getLockedOtherParent：来自家庭面板时锁定另一方，不展示「新建」与换人
 */
export function useAddChild({
  getAnchorMember,
  getVisible,
  close,
  getPresetOtherParent = () => null,
  getLockedOtherParent = () => false,
}) {
  const treeStore = useTreeStore();
  const {
    marriages: existingMarriages,
    activeMarriageBlocked,
    activeSpouseNames,
  } = useMarriageManager({ getAnchorMember });
  const { notify, finish, previewThenCommit } = useGraphWritePreview({ treeStore, close });

  const formRef = ref(null);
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
  });

  const rules = { name: [{ required: true, message: "请输入姓名", trigger: "blur" }] };
  const isLocked = computed(() => !!getLockedOtherParent());

  const partners = computed(() =>
    existingMarriages.value.map((m) => ({ id: m.spouseId, name: m.spouseName })),
  );

  const partnerRole = computed(() => partnerRoleOf(getAnchorMember()?.gender));

  const affiliationOptions = computed(() => {
    const anchor = getAnchorMember();
    const allowUnknown = !anchor?.isSpouseMember;
    const allowNew = !anchor?.isSpouseMember && !isLocked.value;
    const preset = getPresetOtherParent();
    return buildAffiliationOptions({
      partners: partners.value,
      partnerRole: partnerRole.value,
      allowUnknown,
      allowNew,
      ...(isLocked.value && preset != null ? { lockPartnerId: preset } : {}),
    });
  });

  const isNewOtherParent = computed(
    () =>
      form.affiliation === Affil.BORN_NEW || form.affiliation === Affil.ADOPTED_NEW,
  );
  /** 多段婚姻、或无人可选时必须显式选归属（锁定除外） */
  const needSelectOtherParent = computed(
    () => !isLocked.value && partners.value.length !== 1,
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

  const contextInfo = computed(() => {
    if (!existingChildren.value.length) return null;
    return `已有子女：${existingChildren.value.map((m) => m.name).join("、")}`;
  });

  const dialogTitle = computed(() => {
    const anchor = getAnchorMember();
    return anchor ? `添加子女 — ${anchor.name}` : "添加子女";
  });

  function resetForm() {
    form.name = "";
    form.birthDate = "";
    form.deathDate = "";
    form.birthDateLunar = "";
    form.deathDateLunar = "";
    form.gender = Gender.MALE;
    form.newParentName = "";
    form.newParentUnion = UnionMode.MARRIAGE;
    form.affiliation = defaultAffiliation({
      partners: partners.value,
      preset: getPresetOtherParent(),
    });
    nextTick(() => formRef.value?.clearValidate?.());
  }

  watch(getVisible, (visible) => {
    if (visible) resetForm();
  });

  function onClosed() {
    resetForm();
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
    if (!form.affiliation) {
      ElMessage.warning(
        needSelectOtherParent.value
          ? "该成员有多段婚姻/伴侣，请选择此子女的归属（或选「不详」）"
          : "请选择子女归属",
      );
      return;
    }
    if (isNewOtherParent.value) {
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

    await previewThenCommit({
      run: () =>
        applyAddChild({
          treeStore,
          anchor,
          form,
          existingMarriages: existingMarriages.value,
          notify,
          finish,
        }),
      birthDate: form.birthDate || null,
    });
  }

  return {
    formRef,
    form,
    rules,
    Gender,
    affiliationOptions,
    needSelectOtherParent,
    isNewOtherParent,
    isLocked,
    contextInfo,
    dialogTitle,
    onClosed,
    handleSubmit,
  };
}
