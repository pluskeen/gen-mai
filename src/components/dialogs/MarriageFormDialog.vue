<template>
  <el-dialog
    :model-value="modelValue"
    :title="isEdit ? '修改婚姻记录' : '新增婚姻 / 伴侣'"
    width="480px"
    append-to-body
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <el-form ref="formRef" :model="form" :rules="isEdit ? {} : rules" label-width="80px" class="mf-form">
      <template v-if="isEdit">
        <el-form-item label="对方">
          <span class="mf-spouse">
            <b>{{ marriage?.spouseName }}</b>
            <el-tag size="small" effect="plain">{{ marriage?.ordinalText }}</el-tag>
          </span>
        </el-form-item>
      </template>
      <template v-else>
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
          <CalendarDateField v-model="form.birthDate" v-model:lunar-text="form.birthDateLunar" :default-calendar="dateCalendar" placeholder="选择出生日期" />
        </el-form-item>
        <el-form-item label="死亡日期">
          <CalendarDateField v-model="form.deathDate" v-model:lunar-text="form.deathDateLunar" :default-calendar="dateCalendar" placeholder="选择死亡日期" />
        </el-form-item>
      </template>

      <el-form-item label="结合方式">
        <el-radio-group v-model="form.unionMode">
          <el-radio-button :value="UnionMode.MARRIAGE">婚姻</el-radio-button>
          <el-radio-button :value="UnionMode.PARTNER">非婚伴侣</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <template v-if="form.unionMode === UnionMode.MARRIAGE">
        <el-form-item label="婚姻状态">
          <el-radio-group v-model="form.marriageStatus">
            <el-radio-button :value="MarriageStatus.ACTIVE">婚姻存续</el-radio-button>
            <el-radio-button :value="MarriageStatus.DIVORCED">已离婚</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="form.marriageStatus === MarriageStatus.DIVORCED" label="离婚日期">
          <CalendarDateField v-model="form.divorceDate" v-model:lunar-text="form.divorceDateLunar" :default-calendar="dateCalendar" placeholder="选填" />
        </el-form-item>
      </template>
      <div v-else class="mf-tip mf-tip--info">
        <el-icon><InfoFilled /></el-icon>
        非婚伴侣不算婚姻，可作为非婚生子女的父母，不受「只允许一段存续婚姻」限制。
      </div>

      <div v-if="blockedTip" class="mf-tip">
        <el-icon><WarningFilled /></el-icon>
        {{ blockedTip }}
      </div>
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="saving" @click="onSave">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { InfoFilled, WarningFilled } from '@element-plus/icons-vue'
import { computed, reactive, ref, watch } from 'vue'
import { Gender, RelationType } from '../../config/relationTypes'
import { MarriageStatus, UnionMode, useMarriageManager } from '../../composables/useMarriageManager'
import { useTreeListStore } from '../../stores/treeListStore'
import CalendarDateField from '../forms/CalendarDateField.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  /** 当前成员（婚姻的本人一方） */
  member: { type: Object, default: null },
  /** 要修改的婚姻记录（useMarriageManager.marriages 的一项）；为空表示新增 */
  marriage: { type: Object, default: null },
})
const emit = defineEmits(['update:modelValue', 'saved'])

const treeListStore = useTreeListStore()
const dateCalendar = computed(() => treeListStore.activeDateCalendar)
const { activeMarriageBlocked, activeSpouseNames, addMarriage, updateMarriage, canHaveActiveMarriage } =
  useMarriageManager({ getAnchorMember: () => props.member })

const isEdit = computed(() => !!props.marriage)
const formRef = ref(null)
const saving = ref(false)
const rules = {
  name: [{ required: true, message: '请输入配偶姓名', trigger: 'blur' }],
  gender: [{ required: true, message: '请选择性别', trigger: 'change' }],
}

const form = reactive({
  name: '',
  gender: Gender.FEMALE,
  birthDate: '',
  deathDate: '',
  birthDateLunar: '',
  deathDateLunar: '',
  unionMode: UnionMode.MARRIAGE,
  marriageStatus: MarriageStatus.ACTIVE,
  divorceDate: '',
  divorceDateLunar: '',
})

function resetForm() {
  const m = props.marriage
  Object.assign(form, {
    name: '',
    gender: props.member?.gender === Gender.MALE ? Gender.FEMALE : Gender.MALE,
    birthDate: '',
    deathDate: '',
    birthDateLunar: '',
    deathDateLunar: '',
    unionMode: m?.isPartner ? UnionMode.PARTNER : UnionMode.MARRIAGE,
    marriageStatus: m && !m.isPartner && !m.isActive ? MarriageStatus.DIVORCED : MarriageStatus.ACTIVE,
    divorceDate: m?.divorceDate ?? '',
    divorceDateLunar: m?.divorceDateLunar ?? '',
  })
}

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    resetForm()
    formRef.value?.clearValidate?.()
  },
  { immediate: true },
)

/** 「仅一段存续」族谱下，保存后会变成存续婚姻却与现有存续婚姻冲突时给出提示 */
const blockedTip = computed(() => {
  if (form.unionMode !== UnionMode.MARRIAGE || form.marriageStatus !== MarriageStatus.ACTIVE) return ''
  if (!isEdit.value) {
    return activeMarriageBlocked.value
      ? `当前已有存续婚姻（${activeSpouseNames.value}），本族谱设置为只允许一段存续婚姻。请先将现有婚姻标为离婚，或在族谱设置中改为「多段婚姻并存」。`
      : ''
  }
  const m = props.marriage
  if (m.relationType === RelationType.SPOUSE) return ''
  if (!canHaveActiveMarriage(props.member?.id, m.id)) {
    return `「${props.member?.name}」已有存续婚姻，本族谱只允许一段存续婚姻，请先将其标为离婚。`
  }
  if (!canHaveActiveMarriage(m.spouseId, m.id)) {
    return `「${m.spouseName}」已有存续婚姻，本族谱只允许一段存续婚姻。`
  }
  return ''
})

async function onSave() {
  if (saving.value) return
  saving.value = true
  try {
    if (isEdit.value) {
      if (!updateMarriage(props.marriage.id, form)) return
    } else {
      const valid = await formRef.value?.validate().then(() => true, () => false)
      if (!valid) return
      if (!(await addMarriage(form))) return
    }
    emit('saved')
    emit('update:modelValue', false)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.mf-form { padding-top: 4px; }
.mf-spouse { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; }
.mf-tip {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 10px 12px;
  background: rgba(230, 99, 34, 0.08);
  border: 1px solid rgba(230, 99, 34, 0.25);
  border-radius: 6px;
  font-size: 12px;
  color: #c05a20;
  line-height: 1.5;
  margin-top: 8px;
}
.mf-tip .el-icon { flex-shrink: 0; margin-top: 1px; }
.mf-tip--info {
  color: #5b6b78;
  background: rgba(92, 122, 140, 0.08);
  border-color: rgba(92, 122, 140, 0.25);
}
</style>
