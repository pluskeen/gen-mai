<template>
  <el-dialog
    :model-value="modelValue"
    title="婚姻与关系"
    width="720px"
    align-center
    draggable
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div v-if="member" class="relationship-manager">
    <el-alert
      title="当前成员"
      type="info"
      :closable="false"
      style="margin-bottom: 20px"
    >
      <template #default>
        <div style="display: flex; align-items: center; gap: 10px;">
          <el-avatar :src="member.avatar">{{ member.name.charAt(0) }}</el-avatar>
          <span style="font-weight: bold;">{{ member.name }}</span>
          <span>({{ member.gender === Gender.MALE ? '男' : '女' }})</span>
        </div>
      </template>
    </el-alert>

    <!-- 婚姻管理 -->
    <el-card v-if="spouseRelations.length > 0" style="margin-bottom: 20px;">
      <template #header>
        <h4>婚姻 / 伴侣管理</h4>
      </template>
      <div class="marriage-list">
        <div v-for="(row, idx) in spouseRelations" :key="row.id" class="marriage-item">
          <span class="marriage-num">{{ idx + 1 }}</span>
          <el-avatar :size="28" :src="getRelatedMember(row)?.avatar">
            {{ getRelatedMember(row)?.name?.charAt(0) }}
          </el-avatar>
          <span class="marriage-name">{{ getRelatedMember(row)?.name }}</span>
          <el-select
            v-if="row.relationType !== RelationType.PARTNER"
            :model-value="row.attrs?.kind"
            size="small"
            class="marriage-kind-select"
            @update:model-value="(v) => setMarriageKind(row, v)"
          >
            <el-option
              v-for="o in kindOptionsFor(row)"
              :key="o.value"
              :value="o.value"
              :label="o.label"
            />
          </el-select>
          <el-tag
            :type="row.relationType === RelationType.PARTNER ? 'warning' : row.relationType === RelationType.DIVORCED ? 'info' : 'success'"
            size="small"
          >
            {{ row.relationType === RelationType.PARTNER ? '非婚伴侣' : row.relationType === RelationType.DIVORCED ? '已离婚' : '婚姻存续' }}
          </el-tag>
          <el-button-group size="small" style="margin-left:auto">
            <el-button :disabled="idx === 0" @click="moveRel(row.id, 'up')">&#8593;</el-button>
            <el-button :disabled="idx === spouseRelations.length - 1" @click="moveRel(row.id, 'down')">&#8595;</el-button>
          </el-button-group>
          <el-button
            v-if="row.relationType !== RelationType.PARTNER"
            size="small"
            @click="toggleMarriageStatus(row)"
          >
            {{ row.relationType === RelationType.DIVORCED ? '恢复存续' : '标为离婚' }}
          </el-button>
        </div>
      </div>
    </el-card>

    <!-- 现有关系列表 -->
    <el-card>
      <template #header>
        <h4>现有关系（亲子 / 领养 / 兄弟姐妹）</h4>
      </template>
      <div v-if="currentRelations.length === 0" class="rel-empty">暂无关系</div>
      <div v-else class="rel-list">
        <div v-for="row in currentRelations" :key="row.id" class="rel-item">
          <el-avatar :size="32" :src="getRelatedMember(row)?.avatar" class="rel-avatar">
            {{ getRelatedMember(row)?.name?.charAt(0) }}
          </el-avatar>
          <span class="rel-sentence">
            <b>【{{ getRelatedMember(row)?.name }}】</b>是我<b>【{{ getDisplayRelationText(row) }}】</b>
          </span>
          <el-popconfirm title="确定要删除该关系吗？" @confirm="deleteRelation(row.id)">
            <template #reference>
              <el-button size="small" type="danger">删除</el-button>
            </template>
          </el-popconfirm>
        </div>
      </div>
    </el-card>
    </div>
  </el-dialog>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed } from 'vue'
import { Gender, RELATION_TYPE_LABEL, RelationType, UNION_TYPES } from '../../config/relationTypes'
import { checkActiveMarriageAllowed } from '../../domain/marriageRules'
import { listUnionRelations, marriageKindOptions } from '../../domain/unionAttrs'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeStore } from '../../stores/treeStore'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  member: { type: Object, default: null }
})

defineEmits(['update:modelValue'])

const treeStore = useTreeStore()
const treeListStore = useTreeListStore()

const marriagePolicy = computed(() => treeListStore.activeMarriagePolicy)

// 当前成员的婚姻 / 伴侣关系，按其视角排序
const spouseRelations = computed(() => {
  if (!props.member) return []
  return listUnionRelations(props.member.id, treeStore.relationships, UNION_TYPES)
})

function moveRel(relId, direction) {
  treeStore.moveSpouseRelationship(props.member.id, relId, direction)
}

function kindOptionsFor(row) {
  return marriageKindOptions(getRelatedMember(row)?.gender)
}

function setMarriageKind(row, kind) {
  treeStore.updateRelationship(row.id, { attrs: { kind } })
}

function toggleMarriageStatus(row) {
  if (row.relationType === RelationType.DIVORCED) {
    // 检查当前成员是否已有其他存续婚姻（仅「仅一段存续」族谱限制）
    const self = checkActiveMarriageAllowed(marriagePolicy.value, props.member.id, treeStore.relationships, row.id)
    if (!self.ok) {
      ElMessage.error('已有存续婚姻，不允许同时恢复此段婚姻')
      return
    }
    // 检查对方是否已有存续婚姻
    const otherPartyId = row.memberId === props.member.id ? row.relatedId : row.memberId
    const other = checkActiveMarriageAllowed(marriagePolicy.value, otherPartyId, treeStore.relationships, row.id)
    if (!other.ok) {
      const otherName = treeStore.memberMap.get(otherPartyId)?.name ?? '对方'
      ElMessage.error(`「${otherName}」已有存续婚姻，不允许同时恢复此段婚姻`)
      return
    }
    treeStore.updateRelationship(row.id, { relationType: RelationType.SPOUSE })
  } else {
    treeStore.updateRelationship(row.id, { relationType: RelationType.DIVORCED })
  }
}

// 获取当前成员的所有非配偶关系（配偶关系在"婚姻管理"卡片中单独展示）
const currentRelations = computed(() => {
  if (!props.member) return []
  return treeStore.relationships.filter(
    rel => !UNION_TYPES.has(rel.relationType) &&
           (rel.memberId === props.member.id || rel.relatedId === props.member.id)
  )
})



function getRelatedMember(relation) {
  const relatedId = relation.memberId === props.member.id 
    ? relation.relatedId 
    : relation.memberId
  return treeStore.memberMap.get(relatedId)
}

function getRelationTypeText(type) {
  return RELATION_TYPE_LABEL[type] || type
}

function inverseRelationType(type, otherMember) {
  const otherGender = otherMember?.gender
  switch (type) {
    case RelationType.FATHER:
    case RelationType.MOTHER:
      return otherGender === Gender.FEMALE ? RelationType.DAUGHTER : RelationType.SON
    case RelationType.SON:
    case RelationType.DAUGHTER:
    case RelationType.ADOPTED_SON:
    case RelationType.ADOPTED_DAUGHTER:
      return otherGender === Gender.FEMALE ? RelationType.MOTHER : RelationType.FATHER
    case RelationType.ELDER_BROTHER:
    case RelationType.ELDER_SISTER:
      return otherGender === Gender.FEMALE ? RelationType.YOUNGER_SISTER : RelationType.YOUNGER_BROTHER
    case RelationType.YOUNGER_BROTHER:
    case RelationType.YOUNGER_SISTER:
      return otherGender === Gender.FEMALE ? RelationType.ELDER_SISTER : RelationType.ELDER_BROTHER
    case RelationType.SPOUSE:
    case RelationType.DIVORCED:
    case RelationType.REMARRIED:
      return type
    default:
      return type
  }
}

function getDisplayRelationText(row) {
  const related = getRelatedMember(row)
  if (!props.member) return getRelationTypeText(row.relationType)
  if (row.memberId === props.member.id) return getRelationTypeText(row.relationType)
  return getRelationTypeText(inverseRelationType(row.relationType, related))
}

async function deleteRelation(relationId) {
  try {
    await treeStore.deleteRelationship(relationId)
    ElMessage.success('删除关系成功')
  } catch (error) {
    ElMessage.error('删除关系失败')
  }
}
</script>

<style scoped>
.relationship-manager {
  padding: 10px 0;
}

h4 {
  margin: 0;
  font-size: 16px;
  color: #333;
}

.rel-empty {
  color: #aaa;
  text-align: center;
  padding: 20px 0;
  font-size: 14px;
}

.rel-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 240px;
  overflow-y: auto;
}

.rel-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 4px;
  border-bottom: 1px solid #f0f0f0;
}

.rel-item:last-child {
  border-bottom: none;
}

.marriage-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.marriage-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  border-bottom: 1px solid #f0f0f0;
}

.marriage-item:last-child {
  border-bottom: none;
}

.marriage-num {
  font-size: 12px;
  font-weight: 600;
  color: var(--gm-text-muted);
  min-width: 24px;
}

.marriage-name {
  font-size: 14px;
  color: #333;
  flex: 1;
}

.marriage-kind-select {
  width: 96px;
  flex-shrink: 0;
}

.rel-sentence {
  flex: 1;
  font-size: 14px;
  color: #333;
}
</style>
