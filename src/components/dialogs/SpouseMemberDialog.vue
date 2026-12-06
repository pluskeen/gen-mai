<template>
  <el-dialog
    :model-value="modelValue"
    title="管理子女归属"
    width="680px"
    draggable
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="onClosed"
  >
    <div class="section-note">
      每位子女请选择一种归属表达，保存后会同步更新本地关系数据。
    </div>

    <div v-if="childRows.length === 0" class="empty-hint">
      当前成员没有可管理的子女记录。
    </div>

    <div v-else class="child-list">
      <div v-for="child in childRows" :key="child.id" class="child-item">
        <div class="child-head">
          <span class="child-name">{{ child.name }}</span>
          <el-tag size="small" type="info">{{
            child.gender === Gender.FEMALE ? "女" : "男"
          }}</el-tag>
          <el-tag v-if="child.isAdopted" size="small" type="warning"
            >领养</el-tag
          >
        </div>

        <div class="child-line">
          <span>{{ child.name }} 是 {{ child.parentRole }}【{{ child.parentName }}】</span>
          <el-select
            v-model="assignments[child.id]"
            class="assignment-select"
            size="small"
          >
            <el-option
              v-for="opt in buildOptions(child)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </div>

        <div v-if="child.relationId && !child.isAdopted" class="child-line">
          <span>{{ child.name }} 的出身标注</span>
          <el-select
            v-model="legitimacies[child.id]"
            class="assignment-select"
            size="small"
          >
            <el-option label="自动（按双方关系判定）" :value="AUTO_LEGIT" />
            <el-option
              v-for="(label, value) in LEGITIMACY_LABEL"
              :key="value"
              :label="label"
              :value="value"
            />
          </el-select>
        </div>
      </div>
    </div>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" @click="onSave">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage } from "element-plus";
import { computed, reactive, watch } from "vue";
import {
    ADOPTED_TYPES,
    Gender,
    LEGITIMACY_LABEL,
    PARENT_FIRST_TYPES,
    RelationType,
    UNION_TYPES,
} from "../../config/relationTypes.js";
import { useTreeStore } from "../../stores/treeStore.js";

const props = defineProps({
  modelValue: Boolean,
  member: Object,
});
const emit = defineEmits(["update:modelValue"]);

const treeStore = useTreeStore();
const assignments = reactive({});
const legitimacies = reactive({});
// 下拉里「自动」用哨兵值（空串在 el-option 中会被当作未选）
const AUTO_LEGIT = "auto";

const isExternalMember = computed(() => Boolean(props.member?.isSpouseMember));

const parentRoleLabel = computed(() =>
  props.member?.gender === Gender.FEMALE ? "母亲" : "父亲",
);

const clanPartners = computed(() => {
  if (!props.member) return [];
  const memberId = props.member.id;

  return treeStore.relationships
    .filter(
      (r) =>
        UNION_TYPES.has(r.relationType) &&
        (r.memberId === memberId || r.relatedId === memberId),
    )
    .map((r) => {
      const partnerId = r.memberId === memberId ? r.relatedId : r.memberId;
      return treeStore.memberMap.get(partnerId);
    })
    .filter(Boolean)
    .filter((m) => !m.isSpouseMember);
});

const spousePartners = computed(() => {
  if (!props.member || isExternalMember.value) return [];
  const memberId = props.member.id;

  return treeStore.relationships
    .filter(
      (r) =>
        UNION_TYPES.has(r.relationType) &&
        (r.memberId === memberId || r.relatedId === memberId),
    )
    .map((r) => {
      const partnerId = r.memberId === memberId ? r.relatedId : r.memberId;
      return treeStore.memberMap.get(partnerId);
    })
    .filter(Boolean)
    .filter((m) => m.isSpouseMember);
});

function getExternalSpousesOf(memberId) {
  return treeStore.relationships
    .filter(
      (r) =>
        UNION_TYPES.has(r.relationType) &&
        (r.memberId === memberId || r.relatedId === memberId),
    )
    .map((r) => (r.memberId === memberId ? r.relatedId : r.memberId))
    .map((id) => treeStore.memberMap.get(id))
    .filter((m) => m?.isSpouseMember);
}

function roleByGender(gender) {
  return gender === Gender.FEMALE ? "母亲" : "父亲";
}

/** 亲子边上 attrs.otherParentId 指向的外来配偶（在候选里才算），否则无 */
function ownerOf(rel, candidates) {
  const oid = rel?.attrs?.otherParentId;
  if (oid == null) return null;
  return (candidates ?? []).find((p) => p.id === oid)?.id ?? null;
}

const childRows = computed(() => {
  if (!props.member) return [];

  if (isExternalMember.value) {
    const partnerIds = new Set(clanPartners.value.map((p) => p.id));
    const childIds = new Set();

    // 外来配偶视角：显示其族人配偶名下的全部子女（含己出与非己出），便于重新分配。
    for (const r of treeStore.relationships) {
      if (!PARENT_FIRST_TYPES.has(r.relationType)) continue;
      if (!partnerIds.has(r.memberId)) continue;
      childIds.add(r.relatedId);
    }

    return [...childIds]
      .map((childId) => {
        const child = treeStore.memberMap.get(childId);
        if (!child) return null;

        const relationParent = treeStore.relationships.find(
          (r) =>
            partnerIds.has(r.memberId) &&
            r.relatedId === childId &&
            PARENT_FIRST_TYPES.has(r.relationType),
        )?.memberId;

        const clanParent =
          treeStore.memberMap.get(relationParent) ?? clanPartners.value[0] ?? null;

        const optionPartners = clanParent
          ? getExternalSpousesOf(clanParent.id)
          : [];

        const rel = treeStore.relationships.find(
          (r) =>
            partnerIds.has(r.memberId) &&
            r.relatedId === childId &&
            PARENT_FIRST_TYPES.has(r.relationType),
        );

        return {
          id: child.id,
          name: child.name,
          gender: child.gender,
          relationId: rel?.id ?? null,
          isAdopted: rel ? ADOPTED_TYPES.has(rel.relationType) : false,
          legitimacy: rel?.attrs?.legitimacy ?? "",
          ownerExternalId: ownerOf(rel, optionPartners),
          parentName: clanParent?.name ?? props.member?.name ?? "",
          parentRole: roleByGender(clanParent?.gender),
          partnerRole: clanParent?.gender === Gender.FEMALE ? "父亲" : "母亲",
          optionPartners,
        };
      })
      .filter(Boolean);
  }

  return treeStore.relationships
    .filter(
      (r) =>
        r.memberId === props.member.id &&
        PARENT_FIRST_TYPES.has(r.relationType),
    )
    .map((r) => {
      const child = treeStore.memberMap.get(r.relatedId);
      if (!child) return null;
      return {
        id: child.id,
        name: child.name,
        gender: child.gender,
        relationId: r.id,
        isAdopted: ADOPTED_TYPES.has(r.relationType),
        legitimacy: r.attrs?.legitimacy ?? "",
        ownerExternalId: ownerOf(r, spousePartners.value),
        parentName: props.member?.name ?? "",
        parentRole: parentRoleLabel.value,
        partnerRole: props.member?.gender === Gender.FEMALE ? "父亲" : "母亲",
        optionPartners: spousePartners.value,
      };
    })
    .filter(Boolean);
});

function inferChoice(child) {
  const owner = child.optionPartners?.find((sp) => sp.id === child.ownerExternalId);
  if (child.isAdopted) {
    return owner ? `adopted_with_${owner.id}` : "adopted_single";
  }
  return owner ? `born_with_${owner.id}` : "born_single";
}

function buildOptions(child) {
  const options = [];

  for (const partner of child.optionPartners ?? []) {
    options.push({
      value: `born_with_${partner.id}`,
      label: `和${child.partnerRole}【${partner.name}】所生`,
    });
  }

  for (const partner of child.optionPartners ?? []) {
    options.push({
      value: `adopted_with_${partner.id}`,
      label: `和${child.partnerRole}【${partner.name}】领养`,
    });
  }

  options.push({
    value: "adopted_single",
    label: "独自领养",
  });

  options.push({
    value: "born_single",
    label: "另一方不详",
  });

  return options;
}

function relationTypeForChild(childGender, isAdopted) {
  if (isAdopted) {
    return childGender === Gender.FEMALE
      ? RelationType.ADOPTED_DAUGHTER
      : RelationType.ADOPTED_SON;
  }
  return childGender === Gender.FEMALE
    ? RelationType.DAUGHTER
    : RelationType.SON;
}

watch(
  () => [props.modelValue, props.member, childRows.value.length],
  ([visible]) => {
    if (!visible) return;

    // 重置并按当前关系自动填充默认选项
    Object.keys(assignments).forEach((k) => delete assignments[k]);
    Object.keys(legitimacies).forEach((k) => delete legitimacies[k]);
    for (const child of childRows.value) {
      assignments[child.id] = inferChoice(child);
      legitimacies[child.id] = child.legitimacy || AUTO_LEGIT;
    }
  },
  { immediate: true },
);

function onSave() {
  if (!props.member) return;

  for (const child of childRows.value) {
    const choice = assignments[child.id] ?? inferChoice(child);
    const isAdopted = String(choice).startsWith("adopted_");
    const targetType = relationTypeForChild(child.gender, isAdopted);

    let spouseId = null;
    if (
      String(choice).startsWith("born_with_") ||
      String(choice).startsWith("adopted_with_")
    ) {
      // 成员 id 可能是数字或字符串，按文本匹配候选以取回原始 id
      const raw = String(choice).split("_").pop();
      spouseId =
        (child.optionPartners ?? []).find((p) => String(p.id) === raw)?.id ?? null;
    }

    const rel = treeStore.relationships.find(
      (r) => r.id === child.relationId,
    );
    // 领养不适用出身标注；空串 = 自动（清除手动标注）
    const picked = legitimacies[child.id] ?? (child.legitimacy || AUTO_LEGIT);
    const nextLegit = isAdopted || picked === AUTO_LEGIT ? "" : picked;
    const legitChanged = (rel?.attrs?.legitimacy ?? "") !== nextLegit;
    if (
      rel &&
      (rel.relationType !== targetType || rel.attrs?.otherParentId !== spouseId || legitChanged)
    ) {
      treeStore.updateRelationship(rel.id, {
        relationType: targetType,
        attrs: { otherParentId: spouseId, legitimacy: nextLegit || undefined },
      });
    }
  }

  ElMessage.success("子女归属已更新");
  emit("update:modelValue", false);
}

function onClosed() {
  Object.keys(assignments).forEach((k) => delete assignments[k]);
  Object.keys(legitimacies).forEach((k) => delete legitimacies[k]);
}
</script>

<style scoped>
.member-info {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.member-name {
  font-size: 16px;
  font-weight: 600;
}

.birth-date {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.section-note {
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.empty-hint {
  color: var(--el-text-color-placeholder);
  font-size: 13px;
  padding: 10px 0;
}

.child-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 380px;
  overflow-y: auto;
}

.child-item {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 10px;
  background: rgba(255, 255, 255, 0.6);
}

.child-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
}

.child-name {
  font-size: 14px;
  font-weight: 600;
}

.child-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13px;
}

.assignment-select {
  width: 260px;
}
</style>
