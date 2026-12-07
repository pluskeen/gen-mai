<template>
  <el-dialog
    :model-value="modelValue"
    title="管理婚姻"
    width="640px"
    align-center
    draggable
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="closeForm"
  >
    <div v-if="member" class="mm-body">
      <div class="mm-anchor">
        <el-avatar :size="30" :src="member.avatar || ''">{{ member.name?.charAt(0) }}</el-avatar>
        <span class="mm-anchor-name">{{ member.name }}</span>
        <span class="mm-anchor-gender">（{{ member.gender === Gender.MALE ? '男' : '女' }}）</span>
        <el-button v-if="!member.isSpouseMember" type="primary" size="small" class="mm-add" @click="openAdd">新增婚姻 / 伴侣</el-button>
      </div>

      <div v-if="marriages.length === 0" class="mm-empty">暂无婚姻记录</div>
      <div v-else class="mm-list">
        <div v-for="(m, idx) in marriages" :key="m.id" class="mm-item">
          <div class="mm-row">
            <span class="mm-num">{{ m.ordinalText }}</span>
            <el-avatar :size="28">{{ m.spouseName.charAt(0) }}</el-avatar>
            <div class="mm-info">
              <span class="mm-name">{{ m.spouseName }}</span>
              <span v-if="m.divorceText" class="mm-sub">离婚：{{ m.divorceText }}</span>
            </div>
            <el-tag :type="tagType(m)" size="small">{{ statusLabel(m) }}</el-tag>
            <el-button-group size="small">
              <el-button :disabled="idx === 0" title="上移" @click="moveMarriage(m.id, 'up')">&#8593;</el-button>
              <el-button :disabled="idx === marriages.length - 1" title="下移" @click="moveMarriage(m.id, 'down')">&#8595;</el-button>
            </el-button-group>
            <el-button size="small" @click="openEdit(m)">修改</el-button>
          </div>
          <!-- 这段结合下的子女 -->
          <div v-if="groups" class="mm-kids">
            <span class="mm-kids-label">子女</span>
            <span v-if="childrenOf(m).length === 0" class="mm-kids-empty">暂无</span>
            <span v-for="c in childrenOf(m)" :key="c.id" class="mm-kid">
              {{ c.name }}<em v-if="c.isAdopted" class="mm-kid-tag">养</em>
            </span>
            <el-button size="small" link type="primary" class="mm-kids-add" @click="addChild(m.spouseId)">+ 子女</el-button>
          </div>
        </div>
      </div>

      <!-- 另一方不详：子女的另一方明确未知，如私生子、生母不明 -->
      <div v-if="groups" class="mm-extra">
        <div class="mm-extra-head">
          <span class="mm-extra-title">另一方不详</span>
          <el-button size="small" link type="primary" @click="addChild(UNKNOWN_PARENT)">+ 子女</el-button>
        </div>
        <div v-if="groups.unknown.length" class="mm-kids">
          <span v-for="c in groups.unknown" :key="c.id" class="mm-kid">
            {{ c.name }}<em v-if="c.isAdopted" class="mm-kid-tag">养</em>
          </span>
        </div>
        <div v-else class="mm-kids-empty">暂无</div>
      </div>

      <!-- 归属未确认：这些子女还没标明另一方，需要到「子女归属」中确认 -->
      <div v-if="groups && groups.unconfirmed.length" class="mm-extra mm-extra--warn">
        <div class="mm-extra-head">
          <span class="mm-extra-title">归属未确认</span>
        </div>
        <div v-for="c in groups.unconfirmed" :key="c.id" class="mm-assign">
          <span class="mm-kid">
            {{ c.name }}<em v-if="c.isAdopted" class="mm-kid-tag">养</em>
          </span>
          <el-select v-model="picks[c.id]" size="small" placeholder="选择另一方" class="mm-assign-select">
            <el-option
              v-for="m in marriages"
              :key="m.spouseId"
              :value="m.spouseId"
              :label="`${m.spouseName}（${m.ordinalText}）`"
            />
            <el-option :value="UNKNOWN_PARENT" label="另一方不详" />
          </el-select>
          <el-button
            size="small"
            type="primary"
            :disabled="picks[c.id] == null"
            @click="confirmAssign(c)"
          >确定</el-button>
        </div>
        <div class="mm-hint">选择这个孩子的另一方即可确认归属，确认后会自动移到对应的婚姻下。如需调整亲生/领养，请用「子女归属」。</div>
      </div>
    </div>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>

  <MarriageFormDialog
    v-model="formVisible"
    :member="member"
    :marriage="editingMarriage"
  />
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed, reactive, ref } from 'vue'
import { Gender } from '../../config/relationTypes'
import { UNKNOWN_PARENT } from '../../composables/useQuickAddDialog'
import { useMarriageManager } from '../../composables/useMarriageManager'
import { groupChildrenByUnion, planOtherParentAssignment } from '../../domain/familyGroups'
import { useTreeStore } from '../../stores/treeStore'
import MarriageFormDialog from './MarriageFormDialog.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  member: { type: Object, default: null },
})
const emit = defineEmits(['update:modelValue', 'add-child'])

const treeStore = useTreeStore()
const { marriages, moveMarriage } = useMarriageManager({ getAnchorMember: () => props.member })

/** 外来配偶没有自己的子女分组，只在族人视角显示 */
const groups = computed(() => {
  if (!props.member || props.member.isSpouseMember) return null
  return groupChildrenByUnion(props.member.id, treeStore.relationships, treeStore.memberMap, marriages.value)
})

function childrenOf(m) {
  return groups.value?.byUnion.get(m.spouseId) ?? []
}

/** 从某段结合 / 「不详」下添加子女，另一方由快速添加弹框预选 */
function addChild(otherParentId) {
  emit('add-child', { member: props.member, otherParentId })
}

/** 归属未确认的子女 id -> 选中的另一方（成员 id 或 UNKNOWN_PARENT） */
const picks = reactive({})

/** 为未确认归属的子女设置另一方，按 planOtherParentAssignment 的计划写库 */
function confirmAssign(child) {
  const choice = picks[child.id]
  if (choice == null) return
  const otherParentId = choice === UNKNOWN_PARENT ? null : choice
  const ops = planOtherParentAssignment({
    anchorId: props.member.id,
    child,
    otherParentId,
    relationships: treeStore.relationships,
    memberMap: treeStore.memberMap,
  })
  for (const op of ops) {
    if (op.op === 'update') {
      treeStore.updateRelationship(op.relId, { attrs: op.attrs })
    } else {
      treeStore.addRelationship({
        memberId: op.memberId,
        relatedId: op.relatedId,
        relationType: op.relationType,
        attrs: op.attrs,
      })
    }
  }
  delete picks[child.id]
  ElMessage.success(`已确认「${child.name}」的归属`)
}

const formVisible = ref(false)
const editingMarriage = ref(null)

function openAdd() {
  editingMarriage.value = null
  formVisible.value = true
}
function openEdit(m) {
  editingMarriage.value = m
  formVisible.value = true
}
function closeForm() {
  formVisible.value = false
}

const statusLabel = (m) => (m.isPartner ? '非婚伴侣' : m.isActive ? '婚姻存续' : '已离婚')
const tagType = (m) => (m.isPartner ? 'warning' : m.isActive ? 'success' : 'info')
</script>

<style scoped>
.mm-body { padding: 4px 0; }
.mm-anchor {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: rgba(92, 122, 78, 0.07);
  border-radius: 8px;
  margin-bottom: 14px;
}
.mm-anchor-name { font-weight: 600; font-size: 14px; }
.mm-anchor-gender { font-size: 12px; color: var(--gm-text-muted, #888); }
.mm-add { margin-left: auto; }
.mm-empty { color: #aaa; text-align: center; padding: 28px 0; font-size: 14px; }
.mm-list {
  border: 1px solid rgba(200, 196, 188, 0.5);
  border-radius: 8px;
  overflow: hidden;
}
.mm-item + .mm-item { border-top: 1px solid rgba(200, 196, 188, 0.3); }
.mm-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
}
.mm-num { font-size: 12px; font-weight: 600; color: var(--gm-text-muted, #888); min-width: 40px; }
.mm-info { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.mm-name { font-size: 14px; color: #333; }
.mm-sub { font-size: 12px; color: var(--gm-text-muted, #888); }

/* 子女行：挂在对应婚姻下，缩进对齐到姓名处 */
.mm-kids {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 0 14px 10px 64px;
  font-size: 13px;
}
.mm-kids-label { font-size: 12px; color: var(--gm-text-muted, #888); margin-right: 2px; }
.mm-kids-empty { font-size: 12px; color: #bbb; }
.mm-kid {
  padding: 2px 8px;
  border-radius: 10px;
  background: rgba(63, 92, 110, 0.08);
  color: #3a4a55;
}
.mm-kid-tag {
  margin-left: 4px;
  font-style: normal;
  font-size: 11px;
  color: #5f7d72;
}
.mm-kids-add { margin-left: 4px; }

/* 另一方不详 / 归属未确认 */
.mm-extra {
  margin-top: 12px;
  padding: 10px 14px;
  border: 1px solid rgba(200, 196, 188, 0.5);
  border-radius: 8px;
}
.mm-extra--warn {
  border-color: rgba(230, 99, 34, 0.35);
  background: rgba(230, 99, 34, 0.04);
}
.mm-extra-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.mm-extra-title { font-size: 13px; font-weight: 600; color: #444; }
.mm-extra .mm-kids { padding: 0; }
.mm-extra .mm-kids-empty { padding: 0; }
.mm-hint { margin-top: 6px; font-size: 12px; color: #c05a20; }
.mm-assign {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
}
.mm-assign-select { width: 200px; }
</style>
