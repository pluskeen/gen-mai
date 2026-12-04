<template>
  <el-dialog
    :model-value="modelValue"
    :title="dialogTitle"
    width="520px"
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="onClosed"
  >
    <!-- 锚点成员信息条 -->
    <div class="qa-anchor-bar" v-if="anchorMember">
      <el-avatar :size="30" :src="anchorMember.avatar || ''">
        {{ anchorMember.name?.charAt(0) }}
      </el-avatar>
      <span class="qa-anchor-name">{{ anchorMember.name }}</span>
      <span class="qa-anchor-gender">（{{ anchorMember.gender === Gender.MALE ? '男' : '女' }}）</span>
      <span v-if="anchorMember.birthDate" class="qa-anchor-birth">{{ anchorMember.birthDate }}</span>
    </div>

    <!-- 模式选项卡 -->
    <div class="qa-mode-tabs">
      <div
        v-for="m in visibleModes"
        :key="m.value"
        class="qa-mode-tab"
        :class="{
          'qa-mode-tab--active': selectedMode === m.value,
          'qa-mode-tab--disabled': m.value === 'sibling' && !canAddSibling,
        }"
        :title="m.value === 'sibling' && !canAddSibling ? '请先添加父母' : undefined"
        @click="onModeTabClick(m.value)"
      >{{ m.label }}</div>
    </div>

    <!-- 已有关联信息（只读提示） -->
    <div class="qa-context-info" v-if="contextInfo">
      <el-icon style="color:#5c7a4e"><InfoFilled /></el-icon>
      <span>{{ contextInfo }}</span>
    </div>

    <!-- ── 添加子女 ── -->
    <el-form
      v-if="selectedMode === 'child'"
      ref="formRef"
      :model="form"
      :rules="rulesChild"
      label-width="80px"
      class="qa-form"
    >
      <el-form-item label="姓名" prop="name">
        <el-input v-model="form.name" placeholder="请输入姓名" />
      </el-form-item>
      <el-form-item label="称谓" prop="childType">
        <el-radio-group v-model="form.childType">
          <el-radio-button :value="RelationType.SON">儿子</el-radio-button>
          <el-radio-button :value="RelationType.DAUGHTER">女儿</el-radio-button>
          <el-radio-button :value="RelationType.ADOPTED_SON">养子</el-radio-button>
          <el-radio-button :value="RelationType.ADOPTED_DAUGHTER">养女</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="出生日期">
        <el-date-picker
          v-model="form.birthDate"
          type="date"
          value-format="YYYY-MM-DD"
          style="width:100%"
          placeholder="选择日期"
        />
      </el-form-item>
      <el-form-item label="死亡日期">
        <el-date-picker
          v-model="form.deathDate"
          type="date"
          value-format="YYYY-MM-DD"
          style="width:100%"
          placeholder="选择日期"
        />
      </el-form-item>
      <!-- 多段婚姻时，必须选择另一方父/母 -->
      <el-form-item
        v-if="otherParentOptions.length > 0"
        label="另一方"
        :required="needSelectOtherParent"
      >
        <el-select
          v-model="form.otherParentId"
          style="width:100%"
          :placeholder="needSelectOtherParent ? '请选择（必填）' : otherParentOptions[0].spouseName"
          :disabled="!needSelectOtherParent"
        >
          <el-option
            v-for="m in otherParentOptions"
            :key="m.spouseId"
            :value="m.spouseId"
            :label="`${m.spouseName}（${m.isActive ? '存续' : '已离婚'}）`"
          />
        </el-select>
      </el-form-item>
    </el-form>

    <!-- ── 添加父母 ── -->
    <template v-else-if="selectedMode === 'parent'">
      <div v-if="parentBothExist" class="qa-blocked">
        <el-empty description="该成员的父亲和母亲均已设置，无法再添加" :image-size="60" />
      </div>
      <el-form
        v-else
        ref="formRef"
        :model="form"
        :rules="rulesParent"
        label-width="80px"
        class="qa-form"
      >
        <el-form-item label="姓名" prop="name">
          <el-input v-model="form.name" placeholder="请输入姓名" />
        </el-form-item>
        <el-form-item label="称谓" prop="parentType">
          <el-radio-group v-model="form.parentType">
            <el-radio-button :value="RelationType.FATHER" :disabled="alreadyHasFather">
              爸爸{{ alreadyHasFather ? '（已有）' : '' }}
            </el-radio-button>
            <el-radio-button :value="RelationType.MOTHER" :disabled="alreadyHasMother">
              妈妈{{ alreadyHasMother ? '（已有）' : '' }}
            </el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="出生日期">
          <el-date-picker
            v-model="form.birthDate"
            type="date"
            value-format="YYYY-MM-DD"
            style="width:100%"
            placeholder="选择日期"
          />
        </el-form-item>
        <el-form-item label="死亡日期">
          <el-date-picker
            v-model="form.deathDate"
            type="date"
            value-format="YYYY-MM-DD"
            style="width:100%"
            placeholder="选择日期"
          />
        </el-form-item>
      </el-form>
    </template>

    <!-- ── 添加兄弟姐妹（须已有父母，才能挂进族谱树） ── -->
    <template v-else-if="selectedMode === 'sibling'">
      <div v-if="!canAddSibling" class="qa-blocked">
        <el-empty description="请先添加父母，兄弟姐妹才能出现在族谱树中" :image-size="60" />
        <div style="text-align:center;margin-top:8px">
          <el-button type="primary" @click="switchMode('parent')">去添加父母</el-button>
        </div>
      </div>
      <el-form
        v-else
        ref="formRef"
        :model="form"
        :rules="rulesSibling"
        label-width="80px"
        class="qa-form"
      >
        <el-form-item label="姓名" prop="name">
          <el-input v-model="form.name" placeholder="请输入姓名" />
        </el-form-item>
        <el-form-item label="称谓" prop="siblingType">
          <el-radio-group v-model="form.siblingType">
            <el-radio-button :value="RelationType.ELDER_BROTHER">哥哥</el-radio-button>
            <el-radio-button :value="RelationType.YOUNGER_BROTHER">弟弟</el-radio-button>
            <el-radio-button :value="RelationType.ELDER_SISTER">姐姐</el-radio-button>
            <el-radio-button :value="RelationType.YOUNGER_SISTER">妹妹</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="出生日期">
          <el-date-picker
            v-model="form.birthDate"
            type="date"
            value-format="YYYY-MM-DD"
            style="width:100%"
            placeholder="选择日期"
          />
        </el-form-item>
        <el-form-item label="死亡日期">
          <el-date-picker
            v-model="form.deathDate"
            type="date"
            value-format="YYYY-MM-DD"
            style="width:100%"
            placeholder="选择日期"
          />
        </el-form-item>
        <div class="qa-block-tip" style="margin-top:0">
          <el-icon><InfoFilled /></el-icon>
          将挂到同一父母下，并进入族谱树同一辈分。
        </div>
      </el-form>
    </template>

    <!-- ── 编辑配偶 ── -->
    <div v-else-if="selectedMode === 'spouse'">
      <!-- 已有婚姻记录（只读） -->
      <div v-if="existingMarriages.length" class="qa-marriages">
        <div class="qa-marriages-header">已有婚姻记录</div>
        <div
          v-for="(m, idx) in existingMarriages"
          :key="m.id"
          class="qa-marriage-row"
        >
          <span class="qa-marriage-num">第 {{ idx + 1 }} 婚</span>
          <span class="qa-marriage-name">{{ m.spouseName }}</span>
          <span v-if="m.spouseBirthDate" class="qa-marriage-birth">{{ m.spouseBirthDate }}</span>
          <el-tooltip content="点击切换婚姻状态" placement="top" :show-after="300">
            <span
              class="qa-marriage-status"
              :class="m.isActive ? 'qa-marriage-status--active' : 'qa-marriage-status--divorced'"
              @click="toggleMarriageStatus(m)"
            >
              <el-icon><Sort /></el-icon>
              {{ m.isActive ? '婚姻存续' : '已离婚' }}
            </span>
          </el-tooltip>
        </div>
      </div>

      <el-form
        ref="formRef"
        :model="form"
        :rules="rulesSpouse"
        label-width="80px"
        class="qa-form"
      >
        <el-form-item label="姓名" prop="name">
          <el-input v-model="form.name" placeholder="请输入配偶姓名" />
        </el-form-item>
        <el-form-item label="性别" prop="gender">
          <el-radio-group v-model="form.gender">
            <el-radio-button :value="Gender.MALE">男</el-radio-button>
            <el-radio-button :value="Gender.FEMALE">女</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="出生日期">
          <el-date-picker
            v-model="form.birthDate"
            type="date"
            value-format="YYYY-MM-DD"
            style="width:100%"
            placeholder="选择日期"
          />
        </el-form-item>
        <el-form-item label="死亡日期">
          <el-date-picker
            v-model="form.deathDate"
            type="date"
            value-format="YYYY-MM-DD"
            style="width:100%"
            placeholder="选择日期"
          />
        </el-form-item>
        <el-form-item label="婚姻状态" prop="marriageStatus">
          <el-radio-group v-model="form.marriageStatus">
            <el-radio-button value="active">婚姻存续</el-radio-button>
            <el-radio-button value="divorced">已离婚</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <!-- 阻断提示 -->
        <div v-if="hasActiveMarriage && form.marriageStatus === 'active'" class="qa-block-tip">
          <el-icon><WarningFilled /></el-icon>
          当前已有存续婚姻（{{ activeSpouseNames }}），只允许一段存续婚姻。若要添加新婚姻，请先将现有婚姻标为离婚。
        </div>
      </el-form>
    </div>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button
        type="primary"
        :disabled="(selectedMode === 'parent' && parentBothExist) || (selectedMode === 'sibling' && !canAddSibling)"
        @click="handleSubmit"
      >确定</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { InfoFilled, Sort, WarningFilled } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { ACTIVE_SPOUSE_TYPES, Gender, PARENT_FIRST_TYPES, RelationType, SPOUSE_TYPES } from '../../config/relationTypes'
import { useTreeStore } from '../../stores/treeStore'

const props = defineProps({
  modelValue:  { type: Boolean, default: false },
  anchorMember:{ type: Object,  default: null },
  initialMode: { type: String,  default: 'child' },
})
const emit = defineEmits(['update:modelValue'])

const treeStore = useTreeStore()
const formRef     = ref(null)

const MODES = [
  { value: 'child',   label: '添加子女' },
  { value: 'parent',  label: '添加父母' },
  { value: 'sibling', label: '添加兄弟姐妹' },
  { value: 'spouse',  label: '编辑配偶' },
]

const visibleModes = computed(() =>
  props.anchorMember?.isSpouseMember
    ? MODES.filter(m => m.value === 'child' || m.value === 'spouse')
    : MODES
)

const selectedMode = ref(props.initialMode || 'child')

const form = reactive({
  name:          '',
  childType:     RelationType.SON,
  parentType:    RelationType.FATHER,
  siblingType:   RelationType.YOUNGER_BROTHER,
  gender:        Gender.FEMALE,
  birthDate:     null,
  deathDate:     null,
  marriageStatus:'active',
  otherParentId: null,   // 添加子女时选择的另一方父/母
})

// ── 校验规则 ──────────────────────────────────────────────
const rulesChild  = { name: [{ required: true, message: '请输入姓名', trigger: 'blur' }] }
const rulesParent = {
  name:       [{ required: true, message: '请输入姓名',  trigger: 'blur' }],
  parentType: [{ required: true, message: '请选择称谓',  trigger: 'change' }],
}
const rulesSibling = {
  name:        [{ required: true, message: '请输入姓名', trigger: 'blur' }],
  siblingType: [{ required: true, message: '请选择称谓', trigger: 'change' }],
}
const rulesSpouse = {
  name:   [{ required: true, message: '请输入配偶姓名', trigger: 'blur' }],
  gender: [{ required: true, message: '请选择性别',    trigger: 'change' }],
}

// ── 已有子女 ──────────────────────────────────────────────
const existingChildren = computed(() => {
  if (!props.anchorMember) return []
  const anchorId = props.anchorMember.id

  // 直接关系（父/母 → 子）
  const directIds = new Set(
    treeStore.relationships
      .filter(r => PARENT_FIRST_TYPES.has(r.relationType) && r.memberId === anchorId)
      .map(r => r.relatedId)
  )

  // 兜底：从配偶（所有婚姻）的子女中反推，避免因历史数据缺失而显示空
  if (directIds.size === 0) {
    const spouseIds = treeStore.relationships
      .filter(r => SPOUSE_TYPES.has(r.relationType) &&
        (r.memberId === anchorId || r.relatedId === anchorId))
      .map(r => r.memberId === anchorId ? r.relatedId : r.memberId)
    for (const spouseId of spouseIds) {
      treeStore.relationships
        .filter(r => PARENT_FIRST_TYPES.has(r.relationType) && r.memberId === spouseId)
        .forEach(r => directIds.add(r.relatedId))
    }
  }

  return [...directIds].map(id => treeStore.memberMap.get(id)).filter(Boolean)
})

// ── 已有父母检测 ──────────────────────────────────────────
function hasDirectParent(type) {
  if (!props.anchorMember) return false
  const anchorId = props.anchorMember.id
  const expectGender = type === RelationType.MOTHER ? Gender.FEMALE : Gender.MALE
  return treeStore.relationships.some(r => {
    // 子辈→长辈：memberId=子, relatedId=父/母
    if (r.memberId === anchorId && r.relationType === type) return true
    // 长辈→子辈：memberId=父/母, relatedId=子
    if (
      r.relatedId === anchorId &&
      PARENT_FIRST_TYPES.has(r.relationType)
    ) {
      const possibleParent = treeStore.memberMap.get(r.memberId)
      return possibleParent?.gender === expectGender
    }
    return false
  })
}

// 获取 anchor 已有的另一方父/母 id（用于自动绑定配偶关系）
function getExistingParentId(type) {
  if (!props.anchorMember) return null
  const anchorId = props.anchorMember.id
  const expectGender = type === RelationType.MOTHER ? Gender.FEMALE : Gender.MALE
  for (const r of treeStore.relationships) {
    if (r.memberId === anchorId && r.relationType === type) return r.relatedId
    if (r.relatedId === anchorId && PARENT_FIRST_TYPES.has(r.relationType)) {
      const p = treeStore.memberMap.get(r.memberId)
      if (p?.gender === expectGender) return p.id
    }
  }
  return null
}

const alreadyHasFather  = computed(() => hasDirectParent(RelationType.FATHER))
const alreadyHasMother  = computed(() => hasDirectParent(RelationType.MOTHER))
const parentBothExist   = computed(() => alreadyHasFather.value && alreadyHasMother.value)
const canAddSibling     = computed(() => alreadyHasFather.value || alreadyHasMother.value)

// ── 已有婚姻 ─────────────────────────────────────────────
const existingMarriages = computed(() => {
  if (!props.anchorMember) return []
  return treeStore.relationships
    .filter(r =>
      SPOUSE_TYPES.has(r.relationType) &&
      (r.memberId === props.anchorMember.id || r.relatedId === props.anchorMember.id)
    )
    .map(r => {
      const spouseId = r.memberId === props.anchorMember.id ? r.relatedId : r.memberId
      const spouse   = treeStore.memberMap.get(spouseId)
      return {
        id:             r.id,
        spouseId,
        spouseName:     spouse?.name ?? '未知',
        spouseBirthDate: spouse?.birthDate ?? null,
        relationType:   r.relationType,
        isActive:       ACTIVE_SPOUSE_TYPES.has(r.relationType),
      }
    })
})

const hasActiveMarriage = computed(() => existingMarriages.value.some(m => m.isActive))
const activeSpouseNames = computed(() =>
  existingMarriages.value.filter(m => m.isActive).map(m => m.spouseName).join('、')
)

// ── 添加子女时：另一方父/母的选项 ────────────────────────
// 锚定成员的另一方配偶列表（所有婚姻，含离婚）
const otherParentOptions = computed(() => existingMarriages.value)
// 是否需要手动选择（多段婚姻时必选）
const needSelectOtherParent = computed(() => otherParentOptions.value.length > 1)

// ── 已有关联信息提示 ──────────────────────────────────────
const contextInfo = computed(() => {
  if (!props.anchorMember) return null
  if (selectedMode.value === 'child') {
    if (!existingChildren.value.length) return null
    return `已有子女：${existingChildren.value.map(m => m.name).join('、')}`
  }
  if (selectedMode.value === 'parent') {
    const parts = []
    if (alreadyHasFather.value) parts.push('已有爸爸')
    if (alreadyHasMother.value) parts.push('已有妈妈')
    return parts.length ? parts.join('、') : null
  }
  return null
})

// ── 弹框标题 ─────────────────────────────────────────────
const dialogTitle = computed(() => {
  if (!props.anchorMember) return '快速添加'
  return `快速添加 — ${props.anchorMember.name}`
})

function hasActiveMarriageFor(memberId, excludeRelId = null) {
  return treeStore.relationships.some(r =>
    r.id !== excludeRelId &&
    ACTIVE_SPOUSE_TYPES.has(r.relationType) &&
    (r.memberId === memberId || r.relatedId === memberId)
  )
}

function toggleMarriageStatus(m) {
  // 存续 → 离婚；离婚 → 恢复（需两端均无其他存续婚姻）
  if (m.isActive) {
    treeStore.updateRelationship(m.id, { relationType: RelationType.DIVORCED })
    return
  }
  if (hasActiveMarriageFor(props.anchorMember.id, m.id)) {
    ElMessage.error(`「${props.anchorMember.name}」已有存续婚姻，请先在「调整关系」中处理后再恢复`)
    return
  }
  if (hasActiveMarriageFor(m.spouseId, m.id)) {
    ElMessage.error(`「${m.spouseName}」已有存续婚姻，不允许同时恢复此段婚姻`)
    return
  }
  const activeCount = existingMarriages.value.filter(x => x.isActive).length
  const restoreType = existingMarriages.value.indexOf(m) === 0 && activeCount === 0
    ? RelationType.SPOUSE
    : RelationType.REMARRIED
  treeStore.updateRelationship(m.id, { relationType: restoreType })
}

// ── 切换模式时重置表单 ────────────────────────────────────
function initFormForMode(mode) {
  form.name          = ''
  form.birthDate     = null
  form.deathDate     = null
  form.childType     = RelationType.SON
  form.siblingType   = RelationType.YOUNGER_BROTHER
  form.gender        = props.anchorMember?.gender === Gender.MALE ? Gender.FEMALE : Gender.MALE
  form.marriageStatus= 'active'
  // 单段婚姻自动选中，多段婚姻需手动选
  form.otherParentId = otherParentOptions.value.length === 1
    ? otherParentOptions.value[0].spouseId
    : null

  if (mode === 'parent') {
    if      (!alreadyHasFather.value) form.parentType = RelationType.FATHER
    else if (!alreadyHasMother.value) form.parentType = RelationType.MOTHER
    else                               form.parentType = null
  } else {
    form.parentType = null
  }

  nextTick(() => formRef.value?.clearValidate())
}

function switchMode(mode) {
  selectedMode.value = mode
  initFormForMode(mode)
}

function onModeTabClick(mode) {
  if (mode === 'sibling' && !canAddSibling.value) {
    ElMessage.warning('请先添加父母，才能添加兄弟姐妹')
    switchMode('parent')
    return
  }
  switchMode(mode)
}

// 弹框打开时初始化；若意图是兄弟姐妹但尚无父母，落到父母页并提示
watch(() => props.modelValue, visible => {
  if (visible) {
    let mode = props.initialMode || 'child'
    if (mode === 'sibling' && !canAddSibling.value) {
      ElMessage.warning('请先添加父母，才能添加兄弟姐妹')
      mode = 'parent'
    }
    // 外来配偶仅允许子女/配偶
    if (props.anchorMember?.isSpouseMember && mode !== 'child' && mode !== 'spouse') {
      mode = 'child'
    }
    selectedMode.value = mode
    initFormForMode(mode)
  }
})

function onClosed() {
  initFormForMode('child')
}

// ── 提交 ─────────────────────────────────────────────────
async function handleSubmit() {
  if (!props.anchorMember) {
    ElMessage.warning('未选择关联成员')
    return
  }
  if (formRef.value) {
    try { await formRef.value.validate() } catch { return }
  }

  // 多段婚姻必选校验（在出生日期确认之前，避免用户确认后才报错）
  if (selectedMode.value === 'child' && needSelectOtherParent.value && !form.otherParentId) {
    ElMessage.warning('该成员有多段婚姻，请选择此子女属于哪段婚姻的另一方父/母')
    return
  }

  try {
    if (!form.birthDate) {
      await ElMessageBox.confirm(
        '未填写出生日期将影响称呼的推导精度，确定继续？',
        '出生日期未填写',
        { confirmButtonText: '继续', cancelButtonText: '去填写', type: 'warning' }
      )
    }

    const anchorId  = props.anchorMember.id
    const isDeceased= !!form.deathDate
    const birthDate = form.birthDate || null
    const deathDate = form.deathDate || null

    if (selectedMode.value === 'child') {
      const childGender = (form.childType === RelationType.SON || form.childType === RelationType.ADOPTED_SON) ? Gender.MALE : Gender.FEMALE
      const child = treeStore.addMember({ name: form.name, gender: childGender, birthDate, deathDate, isDeceased })
      const isExternalAnchor = !!props.anchorMember.isSpouseMember

      if (isExternalAnchor) {
        // 外来配偶：亲子边挂到主线配偶，并在本人 biologicalChildIds 认领
        const partnerId = form.otherParentId
          || existingMarriages.value.find(m => m.isActive)?.spouseId
          || existingMarriages.value[0]?.spouseId
        if (!partnerId) {
          ElMessage.error('该外来配偶尚未关联主线成员，请先在「调整关系」中添加配偶关系')
          treeStore.deleteMember(child.id)
          return
        }
        treeStore.addRelationship({ memberId: partnerId, relatedId: child.id, relationType: form.childType })
        const existingIds = props.anchorMember.biologicalChildIds ?? []
        if (!existingIds.includes(child.id)) {
          treeStore.updateMember(anchorId, {
            biologicalChildIds: [...existingIds, child.id],
          })
        }
      } else {
        treeStore.addRelationship({ memberId: anchorId, relatedId: child.id, relationType: form.childType })
        // 绑定另一方父/母：外来配偶用 biologicalChildIds，否则建关系记录
        if (form.otherParentId) {
          const otherParent = treeStore.memberMap.get(form.otherParentId)
          if (otherParent?.isSpouseMember) {
            const existingIds = otherParent.biologicalChildIds ?? []
            if (!existingIds.includes(child.id)) {
              treeStore.updateMember(form.otherParentId, {
                biologicalChildIds: [...existingIds, child.id],
              })
            }
          } else {
            const isAdopted = form.childType === RelationType.ADOPTED_SON || form.childType === RelationType.ADOPTED_DAUGHTER
            const otherRelType = isAdopted
              ? (otherParent?.gender === Gender.FEMALE ? RelationType.ADOPTED_DAUGHTER : RelationType.ADOPTED_SON)
              : (otherParent?.gender === Gender.FEMALE ? RelationType.DAUGHTER : RelationType.SON)
            treeStore.addRelationship({ memberId: form.otherParentId, relatedId: child.id, relationType: otherRelType })
          }
        }
      }
      const label = {
        [RelationType.SON]: '儿子',
        [RelationType.DAUGHTER]: '女儿',
        [RelationType.ADOPTED_SON]: '养子',
        [RelationType.ADOPTED_DAUGHTER]: '养女',
      }[form.childType]
      ElMessage.success(`已添加${label}「${form.name}」`)
      emit('update:modelValue', false)

    } else if (selectedMode.value === 'parent') {
      if (!form.parentType)                                                     { ElMessage.warning('请选择称谓'); return }
      if (form.parentType === RelationType.FATHER && alreadyHasFather.value) { ElMessage.warning('已有爸爸，无法重复添加'); return }
      if (form.parentType === RelationType.MOTHER && alreadyHasMother.value) { ElMessage.warning('已有妈妈，无法重复添加'); return }

      const parentGender = form.parentType === RelationType.FATHER ? Gender.MALE : Gender.FEMALE
      const parent = treeStore.addMember({ name: form.name, gender: parentGender, birthDate, deathDate, isDeceased })
      treeStore.addRelationship({ memberId: anchorId, relatedId: parent.id, relationType: form.parentType })

      // 若另一方父/母已存在，自动绑定为配偶，并让新父/母也关联到所有兄弟姐妹
      const otherParentType = form.parentType === RelationType.FATHER ? RelationType.MOTHER : RelationType.FATHER
      const otherParentId = getExistingParentId(otherParentType)
      if (otherParentId) {
        // 对方已有其他存续婚时，只建离婚关系，避免静默制造双存续
        const spouseRelType = hasActiveMarriageFor(otherParentId)
          ? RelationType.DIVORCED
          : RelationType.SPOUSE
        treeStore.addRelationship({ memberId: otherParentId, relatedId: parent.id, relationType: spouseRelType })
        if (spouseRelType === RelationType.DIVORCED) {
          const otherName = treeStore.memberMap.get(otherParentId)?.name ?? '对方'
          ElMessage.warning(`「${otherName}」已有存续婚姻，与新添加的父/母已标为离婚，可在「调整关系」中再调整`)
        }
        // 查 anchor 的所有兄弟姐妹（双向查找，排除 anchor 自身）
        const siblingIds = new Set()
        for (const r of treeStore.relationships) {
          if (!PARENT_FIRST_TYPES.has(r.relationType)) continue
          if (r.memberId === otherParentId && r.relatedId !== anchorId) siblingIds.add(r.relatedId)
          if (r.relatedId !== anchorId && r.memberId !== otherParentId) {
            // 子辈→长辈方向：子是兄弟姐妹，长辈是 otherParent
            if (r.relatedId === otherParentId) siblingIds.add(r.memberId)
          }
        }
        for (const siblingId of siblingIds) {
          const sibling = treeStore.memberMap.get(siblingId)
          if (!sibling) continue
          const sibRelType = sibling.gender === Gender.FEMALE ? RelationType.DAUGHTER : RelationType.SON
          treeStore.addRelationship({ memberId: parent.id, relatedId: siblingId, relationType: sibRelType })
        }
      }

      ElMessage.success(`已添加${form.parentType === RelationType.FATHER ? '爸爸' : '妈妈'}「${form.name}」`)
      emit('update:modelValue', false)

    } else if (selectedMode.value === 'sibling') {
      if (!form.siblingType) { ElMessage.warning('请选择称谓'); return }
      if (!alreadyHasFather.value && !alreadyHasMother.value) {
        ElMessage.error('请先为当前成员添加父母，兄弟姐妹才会出现在族谱树中')
        return
      }
      const isMaleSibling = form.siblingType === RelationType.ELDER_BROTHER
        || form.siblingType === RelationType.YOUNGER_BROTHER
      const siblingGender = isMaleSibling ? Gender.MALE : Gender.FEMALE
      const sibling = treeStore.addMember({
        name: form.name,
        gender: siblingGender,
        birthDate,
        deathDate,
        isDeceased,
      })
      // 同辈边写入时 store 会自动把对方挂到已有父母下
      treeStore.addRelationship({
        memberId: anchorId,
        relatedId: sibling.id,
        relationType: form.siblingType,
      })
      const sibLabel = {
        [RelationType.ELDER_BROTHER]: '哥哥',
        [RelationType.YOUNGER_BROTHER]: '弟弟',
        [RelationType.ELDER_SISTER]: '姐姐',
        [RelationType.YOUNGER_SISTER]: '妹妹',
      }[form.siblingType]
      ElMessage.success(`已添加${sibLabel}「${form.name}」`)
      emit('update:modelValue', false)

    } else if (selectedMode.value === 'spouse') {
      if (form.marriageStatus === 'active' && hasActiveMarriage.value) {
        ElMessage.error(`「${props.anchorMember.name}」已有存续婚姻（${activeSpouseNames.value}），只允许一段存续婚姻。请先在「调整关系」中将现有婚姻标为离婚。`)
        return
      }
      const spouse = treeStore.addMember({ name: form.name, gender: form.gender, birthDate, deathDate, isDeceased, isSpouseMember: true })
      const relType = form.marriageStatus === 'divorced'
        ? RelationType.DIVORCED
        : existingMarriages.value.length === 0 ? RelationType.SPOUSE : RelationType.REMARRIED
      treeStore.addRelationship({ memberId: anchorId, relatedId: spouse.id, relationType: relType })
      ElMessage.success(`已添加配偶「${form.name}」`)
      emit('update:modelValue', false)
    }
  } catch (err) {
    if (err !== 'cancel') ElMessage.error('添加失败')
  }
}
</script>

<style scoped>
.qa-anchor-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: rgba(92,122,78,0.07);
  border-radius: 8px;
  margin-bottom: 16px;
}
.qa-anchor-name   { font-weight: 600; font-size: 14px; }
.qa-anchor-gender { font-size: 12px; color: var(--gm-text-muted, #888); }
.qa-anchor-birth  { font-size: 12px; color: var(--gm-text-muted, #888); margin-left: 4px; }

.qa-mode-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 16px;
  border-bottom: 1px solid rgba(200,196,188,0.5);
  padding-bottom: 0;
}
.qa-mode-tab {
  padding: 8px 16px;
  font-size: 13px;
  color: var(--gm-text-muted, #888);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  transition: color 0.15s, border-color 0.15s;
}
.qa-mode-tab:hover { color: var(--gm-text-primary, #333); }
.qa-mode-tab--active {
  color: #4a7c57;
  border-bottom-color: #4a7c57;
  font-weight: 600;
}
.qa-mode-tab--disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.qa-mode-tab--disabled:hover {
  color: var(--gm-text-muted, #888);
}

.qa-context-info {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  background: rgba(92,122,78,0.07);
  border-radius: 6px;
  font-size: 12px;
  color: #4a7c57;
  margin-bottom: 14px;
}

.qa-form { padding-top: 4px; }

.qa-blocked {
  padding: 20px 0;
}

/* 已有婚姻记录 */
.qa-marriages {
  margin-bottom: 16px;
  border: 1px solid rgba(200,196,188,0.5);
  border-radius: 8px;
  overflow: hidden;
}
.qa-marriages-header {
  padding: 8px 14px;
  font-size: 12px;
  font-weight: 600;
  color: var(--gm-text-muted, #888);
  background: rgba(200,196,188,0.15);
}
.qa-marriage-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-top: 1px solid rgba(200,196,188,0.3);
}
.qa-marriage-num  { font-size: 12px; color: var(--gm-text-muted, #888); min-width: 40px; }
.qa-marriage-name { font-size: 13px; }
.qa-marriage-birth { font-size: 12px; color: var(--gm-text-muted, #888); flex: 1; }

.qa-marriage-status {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
  border: 1px solid;
  transition: opacity 0.15s, box-shadow 0.15s;
  user-select: none;
}
.qa-marriage-status:hover {
  opacity: 0.82;
  box-shadow: 0 1px 4px rgba(0,0,0,0.12);
}
.qa-marriage-status--active {
  color: #4a7c57;
  background: rgba(74,124,87,0.1);
  border-color: rgba(74,124,87,0.35);
}
.qa-marriage-status--divorced {
  color: #888;
  background: rgba(150,150,150,0.08);
  border-color: rgba(150,150,150,0.3);
}

/* 阻断提示 */
.qa-block-tip {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 10px 12px;
  background: rgba(230,99,34,0.08);
  border: 1px solid rgba(230,99,34,0.25);
  border-radius: 6px;
  font-size: 12px;
  color: #c05a20;
  line-height: 1.5;
  margin-top: 8px;
}
.qa-block-tip .el-icon { flex-shrink: 0; margin-top: 1px; }
</style>
