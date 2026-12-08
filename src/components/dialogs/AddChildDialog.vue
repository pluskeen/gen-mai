<template>
  <el-dialog
    :model-value="modelValue"
    :title="dialogTitle"
    width="520px"
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="onClosed"
  >
    <div class="ac-anchor-bar" v-if="anchorMember">
      <el-avatar :size="30" :src="anchorMember.avatar || ''">
        {{ anchorMember.name?.charAt(0) }}
      </el-avatar>
      <span class="ac-anchor-name">{{ anchorMember.name }}</span>
      <span class="ac-anchor-gender">（{{ anchorMember.gender === Gender.MALE ? '男' : '女' }}）</span>
      <span v-if="anchorMember.birthDate || anchorMember.birthDateLunar" class="ac-anchor-birth">{{ formatDateWithLunar(anchorMember.birthDate, { compact: true, lunarText: anchorMember.birthDateLunar }) }}</span>
    </div>

    <div class="ac-context-info" v-if="contextInfo">
      <el-icon style="color:#5c7a4e"><InfoFilled /></el-icon>
      <span>{{ contextInfo }}</span>
    </div>

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="80px"
      class="ac-form"
    >
      <el-form-item label="姓名" prop="name">
        <el-input v-model="form.name" placeholder="请输入姓名" />
      </el-form-item>
      <el-form-item label="称谓" prop="childType">
        <el-radio-group v-model="form.childType">
          <el-radio-button :value="AddRole.SON">儿子</el-radio-button>
          <el-radio-button :value="AddRole.DAUGHTER">女儿</el-radio-button>
          <el-radio-button :value="AddRole.ADOPTED_SON">养子</el-radio-button>
          <el-radio-button :value="AddRole.ADOPTED_DAUGHTER">养女</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="出生日期">
        <CalendarDateField v-model="form.birthDate" v-model:lunar-text="form.birthDateLunar" :default-calendar="dateCalendar" placeholder="选择出生日期" />
      </el-form-item>
      <el-form-item label="死亡日期">
        <CalendarDateField v-model="form.deathDate" v-model:lunar-text="form.deathDateLunar" :default-calendar="dateCalendar" placeholder="选择死亡日期" />
      </el-form-item>

      <!-- 家庭面板入口：另一方已锁定，只展示文案 -->
      <el-form-item v-if="isLocked" label="另一方">
        <div class="ac-locked">{{ presetLabel }}</div>
      </el-form-item>

      <!-- 普通入口：可选手动选择 / 不详 / 新建 -->
      <el-form-item
        v-else-if="otherParentOptions.length > 0 || !anchorMember?.isSpouseMember"
        label="另一方"
        :required="needSelectOtherParent"
      >
        <el-select
          v-model="form.otherParentId"
          style="width:100%"
          :placeholder="needSelectOtherParent ? '请选择（必填）' : '请选择'"
        >
          <el-option
            v-for="m in otherParentOptions"
            :key="m.spouseId"
            :value="m.spouseId"
            :label="`${m.spouseName}（${m.statusText}）`"
          />
          <el-option
            v-if="!anchorMember?.isSpouseMember"
            :value="UNKNOWN_PARENT"
            label="另一方不详"
          />
          <el-option
            v-if="!anchorMember?.isSpouseMember"
            :value="NEW_PARENT"
            label="＋ 新建另一方"
          />
        </el-select>
      </el-form-item>
      <template v-if="!isLocked && isNewOtherParent">
        <el-form-item label="对方姓名" required>
          <el-input v-model="form.newParentName" placeholder="新建的另一方父/母" />
        </el-form-item>
        <el-form-item label="结合方式">
          <el-radio-group v-model="form.newParentUnion">
            <el-radio-button value="marriage">婚姻</el-radio-button>
            <el-radio-button value="partner">非婚伴侣</el-radio-button>
          </el-radio-group>
        </el-form-item>
      </template>
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" @click="handleSubmit">确定</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { InfoFilled } from '@element-plus/icons-vue'
import { computed, toRef } from 'vue'
import CalendarDateField from '../forms/CalendarDateField.vue'
import { formatDateWithLunar } from '../../utils/lunarDate'
import { useTreeListStore } from '../../stores/treeListStore'
import { Gender } from '../../config/relationTypes'
import { AddRole, NEW_PARENT, UNKNOWN_PARENT, useAddChild } from '../../composables/useAddChild'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  anchorMember: { type: Object, default: null },
  /** 预选的另一方（成员 id / UNKNOWN_PARENT）；家庭面板传入时同时锁定 */
  presetOtherParentId: { type: [String, Number], default: null },
  /** 锁定另一方选择（来自「管理婚姻」某段结合下的 + 子女） */
  lockedOtherParent: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const treeListStore = useTreeListStore()
const dateCalendar = computed(() => treeListStore.activeDateCalendar)

const {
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
} = useAddChild({
  getAnchorMember: () => props.anchorMember,
  getPresetOtherParent: () => props.presetOtherParentId,
  getLockedOtherParent: () => props.lockedOtherParent,
  getVisible: toRef(props, 'modelValue'),
  close: (v) => emit('update:modelValue', v),
})
</script>

<style scoped>
.ac-anchor-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: rgba(92,122,78,0.07);
  border-radius: 8px;
  margin-bottom: 16px;
}
.ac-anchor-name   { font-weight: 600; font-size: 14px; }
.ac-anchor-gender { font-size: 12px; color: var(--gm-text-muted, #888); }
.ac-anchor-birth  { font-size: 12px; color: var(--gm-text-muted, #888); margin-left: 4px; }

.ac-context-info {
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

.ac-form { padding-top: 4px; }
.ac-locked {
  width: 100%;
  padding: 0 11px;
  line-height: 32px;
  font-size: 14px;
  color: var(--gm-text-primary, #333);
  background: rgba(0,0,0,0.03);
  border-radius: 4px;
}
</style>
