import { ElMessage, ElMessageBox } from "element-plus";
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
import { buildPreviewHtml, describeGraphChanges } from "../domain/changePreview";
import { useMarriageManager, UnionMode } from "./useMarriageManager";

/** 子女「另一方」选项：明确不详（如私生子、生母不明） */
export const UNKNOWN_PARENT = "__unknown__";
/** 子女「另一方」选项：当场新建一位外来配偶 / 伴侣作为另一方 */
export const NEW_PARENT = "__new__";

/** 表单里选的称谓：决定新成员的性别、是否领养、长幼；写库时换算为与性别无关的关系类型 */
export const AddRole = Object.freeze({
  FATHER: "father",
  MOTHER: "mother",
  SON: "son",
  DAUGHTER: "daughter",
  ADOPTED_SON: "adopted_son",
  ADOPTED_DAUGHTER: "adopted_daughter",
  ELDER_BROTHER: "elder_brother",
  YOUNGER_BROTHER: "younger_brother",
  ELDER_SISTER: "elder_sister",
  YOUNGER_SISTER: "younger_sister",
});

const ROLE_LABEL = {
  [AddRole.FATHER]: "爸爸",
  [AddRole.MOTHER]: "妈妈",
  [AddRole.SON]: "儿子",
  [AddRole.DAUGHTER]: "女儿",
  [AddRole.ADOPTED_SON]: "养子",
  [AddRole.ADOPTED_DAUGHTER]: "养女",
  [AddRole.ELDER_BROTHER]: "哥哥",
  [AddRole.YOUNGER_BROTHER]: "弟弟",
  [AddRole.ELDER_SISTER]: "姐姐",
  [AddRole.YOUNGER_SISTER]: "妹妹",
};
const FEMALE_ROLES = new Set([
  AddRole.MOTHER, AddRole.DAUGHTER, AddRole.ADOPTED_DAUGHTER, AddRole.ELDER_SISTER, AddRole.YOUNGER_SISTER,
]);
const genderOfRole = (role) => (FEMALE_ROLES.has(role) ? Gender.FEMALE : Gender.MALE);
const childRelTypeOf = (role) =>
  role === AddRole.ADOPTED_SON || role === AddRole.ADOPTED_DAUGHTER ? RelationType.ADOPTED_CHILD : RelationType.CHILD;
const isElderRole = (role) => role === AddRole.ELDER_BROTHER || role === AddRole.ELDER_SISTER;
const otherParentRoleOf = (role) => (role === AddRole.FATHER ? AddRole.MOTHER : AddRole.FATHER);

const MODES = [
  { value: "child", label: "添加子女" },
  { value: "parent", label: "添加父母" },
  { value: "sibling", label: "添加兄弟姐妹" },
];

/**
 * 快速添加弹框：模式切换、上下文计算与提交逻辑。
 * @param {import('vue').ToRefs | object} options
 * @param {() => object|null} options.getAnchorMember
 * @param {() => string} options.getInitialMode
 * @param {() => boolean} options.getVisible
 * @param {(v: boolean) => void} options.close
 */
export function useQuickAddDialog({ getAnchorMember, getInitialMode, getVisible, close, getPresetOtherParent = () => null }) {
  const treeStore = useTreeStore();
  const {
    marriagePolicy,
    marriages: existingMarriages,
    activeMarriageBlocked,
    activeSpouseNames,
    canHaveActiveMarriage,
  } = useMarriageManager({ getAnchorMember });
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

  /** 锚点已有的父（role=FATHER）/ 母（role=MOTHER）的 id */
  function getExistingParentId(role) {
    const anchor = getAnchorMember();
    return anchor ? findParentId(anchor.id, genderOfRole(role)) : null;
  }

  const alreadyHasFather = computed(() => getExistingParentId(AddRole.FATHER) != null);
  const alreadyHasMother = computed(() => getExistingParentId(AddRole.MOTHER) != null);
  const parentBothExist = computed(() => alreadyHasFather.value && alreadyHasMother.value);
  const canAddSibling = computed(() => alreadyHasFather.value || alreadyHasMother.value);

  /** 添加父母时已有的另一方父/母（如添加妈妈时的爸爸） */
  const existingCoParent = computed(() => {
    if (!form.parentType) return null;
    const id = getExistingParentId(otherParentRoleOf(form.parentType));
    return id != null ? treeStore.memberMap.get(id) ?? null : null;
  });

  /** 另一方父/母现有的配偶 / 伴侣中，性别对得上的人，可直接选为要添加的父/母 */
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
  /** 新建另一方的性别：与锚点相反（锚点性别未知时按女性） */
  const newParentGender = computed(() =>
    getAnchorMember()?.gender === Gender.FEMALE ? Gender.MALE : Gender.FEMALE,
  );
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
    // 从家庭面板某段结合下进入时，另一方已确定，覆盖默认值
    const preset = getPresetOtherParent();
    if (mode === "child" && preset != null) form.otherParentId = preset;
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

  // 同步执行：必须在赋值的当下完成，不能拖到提交流程中的微任务里，否则会读到试跑产生的临时状态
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

  /** 没有父母时仍可切到兄弟姐妹面板，由面板本身给出提示与「去添加父母」入口 */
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

  /**
   * 试跑期间（recorder 非空）不弹出提示、不关闭弹框，而是把提示收集起来；
   * 正式提交时才真正弹出。error 会阻断提交，warning 会出现在预览里。
   */
  let recorder = null;
  const notify = {
    success(msg) {
      if (!recorder) ElMessage.success(msg);
    },
    warning(msg) {
      if (recorder) recorder.push({ type: "warning", text: msg });
      else ElMessage.warning(msg);
    },
    error(msg) {
      if (recorder) recorder.push({ type: "error", text: msg });
      else ElMessage.error(msg);
    },
  };
  function finish() {
    if (!recorder) close(false);
  }

  const cloneRows = (rows) => JSON.parse(JSON.stringify(rows ?? []));

  /**
   * 在克隆出来的数据上试跑 run，结束后还原 store。
   * 原数组从不被原地修改（store 的增删改都是替换 ref 或新建数组），
   * 所以把 ref 指回原数组即可完整还原，不会残留试跑数据。
   */
  function simulate(run) {
    const origMembers = treeStore.members;
    const origRels = treeStore.relationships;
    const origBin = treeStore.recycleBin;
    treeStore.members = cloneRows(origMembers);
    treeStore.relationships = cloneRows(origRels);
    treeStore.recycleBin = cloneRows(origBin);
    recorder = [];
    try {
      run(); // 必须同步：中间不能让出事件循环，否则 watch 等异步回调会读到试跑状态
      return {
        notes: recorder,
        members: treeStore.members,
        relationships: treeStore.relationships,
        beforeMembers: origMembers,
        beforeRels: origRels,
      };
    } finally {
      recorder = null;
      treeStore.members = origMembers;
      treeStore.relationships = origRels;
      treeStore.recycleBin = origBin;
      treeStore.consumeActionDesc(); // 丢弃试跑产生的操作记录描述
    }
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

    const isDeceased = !!form.deathDate;
    const birthDate = form.birthDate || null;
    const deathDate = form.deathDate || null;
    const birthDateLunar = birthDate ? (form.birthDateLunar || "") : "";
    const deathDateLunar = deathDate ? (form.deathDateLunar || "") : "";
    const payload = { anchor, anchorId: anchor.id, birthDate, deathDate, birthDateLunar, deathDateLunar, isDeceased };

    // 先试跑一遍拿到真实变更清单；有阻断性错误则直接报错、不写入
    let sim;
    try {
      sim = simulate(() => runSubmit(payload));
    } catch {
      ElMessage.error("添加失败");
      return;
    }
    const blocking = sim.notes.filter((n) => n.type === "error");
    if (blocking.length) {
      blocking.forEach((n) => ElMessage.error(n.text));
      return;
    }
    const changeLines = describeGraphChanges({
      beforeMembers: sim.beforeMembers,
      beforeRels: sim.beforeRels,
      afterMembers: sim.members,
      afterRels: sim.relationships,
    });
    if (!changeLines.length) return;

    const warnings = sim.notes.filter((n) => n.type === "warning").map((n) => n.text);
    if (!birthDate && !isExistingParentPick.value) {
      warnings.unshift("未填写出生日期，将影响称呼的推导精度");
    }
    try {
      await ElMessageBox.confirm(buildPreviewHtml(changeLines, warnings), "确认添加", {
        confirmButtonText: "确认添加",
        cancelButtonText: "返回修改",
        type: warnings.length ? "warning" : "info",
        dangerouslyUseHTMLString: true,
      });
    } catch {
      return; // 取消：不写入
    }

    try {
      runSubmit(payload);
    } catch {
      ElMessage.error("添加失败");
    }
  }

  function runSubmit(payload) {
    if (selectedMode.value === "child") submitChild(payload);
    else if (selectedMode.value === "parent") submitParent(payload);
    else if (selectedMode.value === "sibling") submitSibling(payload);
  }

  function submitChild({ anchor, anchorId, birthDate, deathDate, birthDateLunar, deathDateLunar, isDeceased }) {
    const childGender = genderOfRole(form.childType);
    const childRelType = childRelTypeOf(form.childType);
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
    // 不改写 form（试跑与正式提交要读到同样的选择），用本地变量保存另一方 id
    let chosenOther = form.otherParentId;
    if (!isExternalAnchor && isNewOtherParent.value) {
      chosenOther = createOtherParent(anchorId);
    }

    if (isExternalAnchor) {
      const partnerId =
        (chosenOther !== UNKNOWN_PARENT && chosenOther) ||
        existingMarriages.value.find((m) => m.isActive)?.spouseId ||
        existingMarriages.value[0]?.spouseId;
      if (!partnerId) {
        notify.error("该外来配偶没有关联的主线成员（数据不完整），无法为其添加子女；请先删除后，从主线成员处重新「添加配偶」");
        treeStore.deleteMember(child.id);
        return;
      }
      treeStore.addRelationship({
        memberId: partnerId,
        relatedId: child.id,
        relationType: childRelType,
        attrs: { otherParentId: anchorId },
      });
    } else {
      const otherUnknown = chosenOther === UNKNOWN_PARENT;
      const otherParentId = otherUnknown ? null : chosenOther;
      treeStore.addRelationship({
        memberId: anchorId,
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
            attrs: { otherParentId: anchorId },
          });
        }
      }
    }
    notify.success(`已添加${ROLE_LABEL[form.childType]}「${form.name}」`);
    finish();
  }

  /**
   * 把 parentId 记为 childId 的父/母，另一方为 coParentId：
   * 族内成员写一条亲子边；外来配偶不写亲子边，只记在另一方到子女的边上
   */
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

  /**
   * 另一方名下的其他子女，只有能确定与锚点同父同母时才一并挂到 parentId 下：
   * 另一方只有与 parentId 这一段结合、该子女的另一方尚未确认、且还没有同性别的父/母。
   * 已归属别的婚姻 / 伴侣或明确「不详」的子女不动，避免同父异母被错挂。
   */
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
    });
    return other.id;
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
    // 没有父母时面板已直接提示且确定按钮禁用，这里静默兜底，不再弹出二次提示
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
