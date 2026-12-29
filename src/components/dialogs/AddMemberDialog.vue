<template>
  <el-dialog
    :model-value="modelValue"
    title="新建成员"
    width="420px"
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="resetForm"
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-width="80px">
      <el-form-item label="姓名" prop="name">
        <el-input v-model="form.name" placeholder="请输入姓名" />
      </el-form-item>
      <el-form-item label="性别" prop="gender">
        <el-radio-group v-model="form.gender">
          <el-radio-button :value="Gender.MALE">男</el-radio-button>
          <el-radio-button :value="Gender.FEMALE">女</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="出生日期">
        <CalendarDateField
          v-model="form.birthDate"
          v-model:lunar-text="form.birthDateLunar"
          :default-calendar="dateCalendar"
          placeholder="选择出生日期"
        />
      </el-form-item>
      <el-form-item label="死亡日期">
        <CalendarDateField
          v-model="form.deathDate"
          v-model:lunar-text="form.deathDateLunar"
          :default-calendar="dateCalendar"
          placeholder="选择死亡日期"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" @click="handleSubmit">确定</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, reactive, ref } from 'vue'
import { Gender } from '../../config/relationTypes'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeStore } from '../../stores/treeStore'
import CalendarDateField from '../forms/CalendarDateField.vue'

defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const treeStore = useTreeStore()
const treeListStore = useTreeListStore()
const dateCalendar = computed(() => treeListStore.activeDateCalendar)
const formRef = ref(null)

const form = reactive({
  name:           '',
  gender:         null,
  birthDate:      '',
  deathDate:      '',
  birthDateLunar: '',
  deathDateLunar: '',
})

const rules = {
  name:   [{ required: true, message: '请输入姓名', trigger: 'blur' }],
  gender: [{ required: true, message: '请选择性别', trigger: 'change' }],
}

function resetForm() {
  Object.assign(form, {
    birthDate: '', deathDate: '', birthDateLunar: '', deathDateLunar: '',
  })
  // 姓名 / 性别是 prop 字段：用 resetFields 回到初始值并清掉校验态。
  // 直接在关闭时赋 gender=null 会触发 change 校验，其失败回调晚于 clearValidate，
  // 下一次打开就会看到「请选择性别」的残留错误。
  formRef.value?.resetFields?.()
}

async function handleSubmit() {
  try {
    await formRef.value.validate()
    if (!form.birthDate) {
      await ElMessageBox.confirm(
        '未填写出生日期将影响称呼的推导精度，确定继续？',
        '出生日期未填写',
        { confirmButtonText: '继续', cancelButtonText: '去填写', type: 'warning' }
      )
    }
    treeStore.addMember({
      name:           form.name,
      gender:         form.gender,
      birthDate:      form.birthDate || null,
      deathDate:      form.deathDate || null,
      birthDateLunar: form.birthDate ? (form.birthDateLunar || '') : '',
      deathDateLunar: form.deathDate ? (form.deathDateLunar || '') : '',
      isDeceased:     !!form.deathDate,
    })
    emit('update:modelValue', false)
    ElMessage.success('添加成功')
  } catch (err) {
    if (err !== false && err !== 'cancel') ElMessage.error('添加失败')
  }
}
</script>

