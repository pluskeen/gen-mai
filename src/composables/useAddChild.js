import { ElMessage } from "element-plus";
import { computed, nextTick, reactive, ref, watch } from "vue";
import { CHILD_TYPES, Gender, RelationType, UNION_TYPES } from "../config/relationTypes";
import { useTreeStore } from "../stores/treeStore";
import {
  AddRole,
  NEW_PARENT,
  ROLE_LABEL,
  UNKNOWN_PARENT,
  childRelTypeOf,
  genderOfRole,
} from "./addRoles";
import { useGraphWritePreview } from "./useGraphWritePreview";
import { useMarriageManager, UnionMode } from "./useMarriageManager";

export { AddRole, NEW_PARENT, UNKNOWN_PARENT } from "./addRoles";

/**
 * 写入一位子女（与表单 / 弹框无关的纯落库逻辑）。
 * 试跑与正式提交共用；不改写 form，新建另一方时用本地变量承接 id。
 */
export function applyAddChild({
  treeStore,
  anchor,
  form,
  existingMarriages,
  notify,
  finish,
}) {
  const childGender = genderOfRole(form.childType);
  const childRelType = childRelTypeOf(form.childType);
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
  let chosenOther = form.otherParentId;
  if (!isExternalAnchor && form.otherParentId === NEW_PARENT) {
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
    const otherUnknown = chosenOther === UNKNOWN_PARENT;
    const otherParentId = otherUnknown ? null : chosenOther;
    treeStore.addRelationship({
      memberId: anchor.id,
      relatedId: child.id,
      relationType: childRelType,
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
        treeStore.addRelationship({
          memberId: otherParentId,
          relatedId: child.id,
          relationType: childRelType,
          attrs: { otherParentId: anchor.id },
        });
      }
    }
  }

  notify.success(`已添加${ROLE_LABEL[form.childType]}「${form.name}」`);
  finish();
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
 * getLockedOtherParent：来自家庭面板时锁定另一方，不展示「新建」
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
    childType: AddRole.SON,
    birthDate: "",
    deathDate: "",
    birthDateLunar: "",
    deathDateLunar: "",
    otherParentId: null,
    newParentName: "",
    newParentUnion: UnionMode.MARRIAGE,
  });

  const rules = { name: [{ required: true, message: "请输入姓名", trigger: "blur" }] };
  const otherParentOptions = computed(() => existingMarriages.value);
  const isNewOtherParent = computed(() => form.otherParentId === NEW_PARENT);
  const needSelectOtherParent = computed(() => otherParentOptions.value.length > 1);
  const isLocked = computed(() => !!getLockedOtherParent());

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

  const presetLabel = computed(() => {
    const preset = form.otherParentId;
    if (preset == null) return null;
    if (preset === UNKNOWN_PARENT) return "另一方不详";
    const m = otherParentOptions.value.find((o) => o.spouseId === preset);
    return m ? `${m.spouseName}（${m.statusText}）` : treeStore.memberMap.get(preset)?.name ?? String(preset);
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
    form.childType = AddRole.SON;
    form.newParentName = "";
    form.newParentUnion = UnionMode.MARRIAGE;

    const preset = getPresetOtherParent();
    if (preset != null) {
      form.otherParentId = preset;
    } else {
      form.otherParentId =
        otherParentOptions.value.length === 1 ? otherParentOptions.value[0].spouseId : null;
    }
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
    if (!isLocked.value && needSelectOtherParent.value && !form.otherParentId) {
      ElMessage.warning("该成员有多段婚姻/伴侣，请选择此子女的另一方父/母（或选「不详」）");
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
    otherParentOptions,
    needSelectOtherParent,
    isNewOtherParent,
    isLocked,
    presetLabel,
    contextInfo,
    dialogTitle,
    onClosed,
    handleSubmit,
  };
}
