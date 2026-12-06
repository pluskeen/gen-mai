<template>
  <el-dialog
    :model-value="modelValue"
    title="调整关系"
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

    <!-- 添加关系 -->
    <el-card style="margin-bottom: 20px;">
      <template #header>
        <h4>添加新关系</h4>
      </template>
      <el-alert v-if="isSpouseMember" type="warning" :closable="false" show-icon
        title="该成员为外来配偶，只允许添加子女关系" style="margin-bottom:12px" />
      <el-form :model="newRelation" inline>
        <el-form-item label="关系人">
          <el-select
            v-model="newRelation.relatedId"
            placeholder="选择关系人"
            filterable
            style="width: 200px"
          >
            <el-option
              v-for="m in otherMembers"
              :key="m.id"
              :label="memberLabel(m)"
              :value="m.id"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="TA是我">
          <el-select v-model="newRelation.relationType" style="width: 150px">
            <el-option-group v-if="!isSpouseMember" label="长辈">
              <el-option label="爸爸" :value="RelationType.FATHER" />
              <el-option label="妈妈" :value="RelationType.MOTHER" />
            </el-option-group>
            <el-option-group label="晚辈">
              <el-option label="儿子" :value="RelationType.SON" />
              <el-option label="女儿" :value="RelationType.DAUGHTER" />
              <el-option label="养子" :value="RelationType.ADOPTED_SON" />
              <el-option label="养女" :value="RelationType.ADOPTED_DAUGHTER" />
            </el-option-group>
            <el-option-group v-if="!isSpouseMember" label="同辈（无共同父母时）">
              <el-option label="哥哥" :value="RelationType.ELDER_BROTHER" />
              <el-option label="弟弟" :value="RelationType.YOUNGER_BROTHER" />
              <el-option label="姐姐" :value="RelationType.ELDER_SISTER" />
              <el-option label="妹妹" :value="RelationType.YOUNGER_SISTER" />
            </el-option-group>
            <el-option-group v-if="!isSpouseMember" label="配偶">
              <el-option label="配偶" :value="RelationType.SPOUSE" />
              <el-option label="前配偶" :value="RelationType.DIVORCED" />
              <el-option label="伴侣（非婚）" :value="RelationType.PARTNER" />
            </el-option-group>
          </el-select>
        </el-form-item>

        <el-form-item>
          <el-button type="primary" @click="addRelation">
            <el-icon><Plus /></el-icon>
            添加
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 现有关系列表 -->
    <el-card>
      <template #header>
        <h4>现有关系</h4>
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
import { Plus } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, ref } from 'vue'
import { ACTIVE_SPOUSE_TYPES, ADOPTED_TYPES, Gender, RELATION_TYPE_LABEL, RelationType, SIBLING_TYPES, UNION_TYPES } from '../../config/relationTypes'
import { checkActiveMarriageAllowed } from '../../domain/marriageRules'
import { listUnionRelations, marriageKindOptions } from '../../domain/unionAttrs'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeStore } from '../../stores/treeStore'
import { isSpousePerspective } from '../../utils/kinship/perspectiveResolver.js'
import { formatDateWithLunar } from '../../utils/lunarDate'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  member: { type: Object, default: null }
})

const emit = defineEmits(['update:modelValue'])

const treeStore = useTreeStore()
const treeListStore = useTreeListStore()

const isSpouseMember = computed(() =>
  props.member ? isSpousePerspective(props.member.id, treeStore.memberMap) : false
)

function memberLabel(m) {
  const gender = m.gender === Gender.MALE ? '男' : '女'
  const birth = (m.birthDate || m.birthDateLunar)
    ? '·' + formatDateWithLunar(m.birthDate, { compact: true, lunarText: m.birthDateLunar })
    : ''
  return `${m.name} (${gender}${birth})`
}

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

const newRelation = ref({
  relatedId: null,
  relationType: null
})

// 获取除当前成员外的其他成员
const otherMembers = computed(() => {
  if (!props.member) return []
  return treeStore.members.filter(m => m.id !== props.member.id)
})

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

function hasDirectParentRelation(memberId, parentType) {
  const member = treeStore.memberMap.get(memberId)
  const expectGender = parentType === RelationType.MOTHER ? Gender.FEMALE : Gender.MALE
  return treeStore.relationships.some(r => {
    // child-first：member -> parent
    if (r.memberId === memberId && r.relationType === parentType) return true

    // parent-first：parent -> member（通过 son/daughter 等）
    if (
      r.relatedId === memberId &&
      (ADOPTED_TYPES.has(r.relationType) ||
       r.relationType === RelationType.SON || r.relationType === RelationType.DAUGHTER)
    ) {
      const possibleParent = treeStore.memberMap.get(r.memberId)
      return (possibleParent?.gender ?? member?.gender) === expectGender
    }
    return false
  })
}

async function addRelation() {
  if (!newRelation.value.relatedId) {
    ElMessage.warning('请选择关系人')
    return
  }
  if (!newRelation.value.relationType) {
    ElMessage.warning('请选择关系类型')
    return
  }

  if (newRelation.value.relationType === RelationType.MOTHER && hasDirectParentRelation(props.member.id, RelationType.MOTHER)) {
    ElMessage.warning('该成员已存在妈妈关系，请先删除后再调整')
    return
  }
  if (newRelation.value.relationType === RelationType.FATHER && hasDirectParentRelation(props.member.id, RelationType.FATHER)) {
    ElMessage.warning('该成员已存在爸爸关系，请先删除后再调整')
    return
  }

  if (ACTIVE_SPOUSE_TYPES.has(newRelation.value.relationType)) {
    const self = checkActiveMarriageAllowed(marriagePolicy.value, props.member.id, treeStore.relationships)
    if (!self.ok) {
      ElMessage.error('已有存续婚姻，请先将现有婚姻标为离婚后再添加（或在族谱设置中改为「多段婚姻并存」）')
      return
    }
    const otherId = newRelation.value.relatedId
    const other = checkActiveMarriageAllowed(marriagePolicy.value, otherId, treeStore.relationships)
    if (!other.ok) {
      const otherName = treeStore.memberMap.get(otherId)?.name ?? '对方'
      ElMessage.error(`「${otherName}」已有存续婚姻，不允许再添加存续婚姻`)
      return
    }
  }

  if (SIBLING_TYPES.has(newRelation.value.relationType)) {
    const other = treeStore.memberMap.get(newRelation.value.relatedId)
    const expectMale = newRelation.value.relationType === RelationType.ELDER_BROTHER
      || newRelation.value.relationType === RelationType.YOUNGER_BROTHER
    if (expectMale && other?.gender !== Gender.MALE) {
      ElMessage.warning('哥哥/弟弟只能关联男性成员')
      return
    }
    if (!expectMale && other?.gender !== Gender.FEMALE) {
      ElMessage.warning('姐姐/妹妹只能关联女性成员')
      return
    }
    const selfParents = treeStore.listParentIdsFor(props.member.id)
    const otherParents = treeStore.listParentIdsFor(newRelation.value.relatedId)
    if (selfParents.length === 0 && otherParents.length === 0) {
      ElMessage.error('双方都没有父母记录，无法放入族谱树。请先添加父母。')
      return
    }
  }

  // 检查是否已存在相同关系
  const exists = treeStore.relationships.some(r =>
    r.relationType === newRelation.value.relationType &&
    ((r.memberId === props.member.id && r.relatedId === newRelation.value.relatedId) ||
     (r.memberId === newRelation.value.relatedId && r.relatedId === props.member.id))
  )
  if (exists) {
    ElMessage.warning('该关系已存在，无需重复添加')
    return
  }

  try {
    await treeStore.addRelationship({
      memberId: props.member.id,
      relatedId: newRelation.value.relatedId,
      relationType: newRelation.value.relationType
    })

    ElMessage.success('添加关系成功')
    
    // 重置表单
    newRelation.value = {
      relatedId: null,
      relationType: null
    }
  } catch (error) {
    ElMessage.error('添加关系失败')
  }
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
