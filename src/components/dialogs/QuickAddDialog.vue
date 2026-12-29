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
      <el-avatar :size="30" :src="previewAvatarSrc(anchorMember.avatar || '')">
        {{ anchorMember.name?.charAt(0) }}
      </el-avatar>
      <span class="qa-anchor-name">{{ anchorMember.name }}</span>
      <span class="qa-anchor-gender">（{{ anchorMember.gender === Gender.MALE ? '男' : '女' }}）</span>
      <span v-if="anchorMember.birthDate || anchorMember.birthDateLunar" class="qa-anchor-birth">{{ formatDateWithLunar(anchorMember.birthDate, { compact: true, lunarText: anchorMember.birthDateLunar }) }}</span>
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
      <!-- 归属：与「子女归属」同构（所生 / 领养 / 不详 / 新建） -->
      <el-form-item
        v-if="affiliationOptions.length > 0"
        label="归属"
        :required="needSelectOtherParent"
      >
        <el-select
          v-model="form.affiliation"
          style="width:100%"
          :placeholder="needSelectOtherParent ? '请选择（必填）' : '请选择'"
        >
          <el-option
            v-for="opt in affiliationOptions"
            :key="opt.value"
            :value="opt.value"
            :label="opt.label"
          />
        </el-select>
      </el-form-item>
      <template v-if="isNewOtherParent">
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
        <el-form-item label="性别" prop="gender">
          <el-radio-group v-model="form.gender">
            <el-radio-button :value="Gender.MALE" :disabled="alreadyHasFather">
              男{{ alreadyHasFather ? '（已有）' : '' }}
            </el-radio-button>
            <el-radio-button :value="Gender.FEMALE" :disabled="alreadyHasMother">
              女{{ alreadyHasMother ? '（已有）' : '' }}
            </el-radio-button>
          </el-radio-group>
        </el-form-item>
        <!-- 另一方父/母已有配偶 / 伴侣时：可直接选其中一位，避免重复建人 -->
        <el-form-item
          v-if="parentCandidates.length"
          :label="`${parentRole === AddRole.FATHER ? '爸爸' : '妈妈'}是`"
          required
        >
          <el-select
            v-model="form.parentPick"
            style="width:100%"
            :placeholder="parentCandidates.length > 1 ? '请选择（必填）' : '请选择'"
          >
            <el-option
              v-for="c in parentCandidates"
              :key="c.id"
              :value="c.id"
              :label="c.label"
            />
            <el-option :value="NEW_PARENT" label="＋ 新建" />
          </el-select>
          <div class="qa-field-hint">
            从「{{ existingCoParent?.name }}」的婚姻 / 伴侣中选择；都不是时选「新建」
          </div>
        </el-form-item>
        <template v-if="!isExistingParentPick">
          <el-form-item label="姓名" prop="name">
            <el-input v-model="form.name" placeholder="请输入姓名" />
          </el-form-item>
          <el-form-item v-if="creatingExternalParent" label="本谱血脉">
            <el-radio-group v-model="form.newParentIsClan">
              <el-radio-button :value="true" :disabled="!canPickMainline">是</el-radio-button>
              <el-radio-button :value="false">否</el-radio-button>
            </el-radio-group>
            <div class="qa-field-hint">
              请确认本次添加的「{{ parentRole === AddRole.FATHER ? '爸爸' : '妈妈' }}」是本族谱内的血脉还是外来配偶。
              <template v-if="canPickMainline">
                <br />
                选「是」：新建的这位成为本谱血脉，原「{{ existingCoParent?.name }}」转为外来配偶；选「否」：新建的这位是外来配偶。
              </template>
              <template v-else>
                <br />
                「{{ existingCoParent?.name }}」在本谱已有父母、兄弟姐妹或其他婚姻，本次添加的「{{ parentRole === AddRole.FATHER ? '爸爸' : '妈妈' }}」只能是外来配偶。
              </template>
            </div>
          </el-form-item>
          <el-form-item label="出生日期">
            <CalendarDateField v-model="form.birthDate" v-model:lunar-text="form.birthDateLunar" :default-calendar="dateCalendar" placeholder="选择出生日期" />
          </el-form-item>
          <el-form-item label="死亡日期">
            <CalendarDateField v-model="form.deathDate" v-model:lunar-text="form.deathDateLunar" :default-calendar="dateCalendar" placeholder="选择死亡日期" />
          </el-form-item>
        </template>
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
        <div class="qa-block-tip" style="margin-top:0">
          <el-icon><InfoFilled /></el-icon>
          <span>将挂到同一父母下。长幼由出生日期自动判定；未填生日时称谓不定。</span>
        </div>
      </el-form>
    </template>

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
import { InfoFilled } from '@element-plus/icons-vue'
import { computed, toRef } from 'vue'
import CalendarDateField from '../forms/CalendarDateField.vue'
import { formatDateWithLunar } from '../../utils/lunarDate'
import { useTreeListStore } from '../../stores/treeListStore'
import { AddRole, NEW_PARENT, useQuickAddDialog } from '../../composables/useQuickAddDialog'
import { previewAvatarSrc } from '../../domain/avatarPresets'

const props = defineProps({
  modelValue:  { type: Boolean, default: false },
  anchorMember:{ type: Object,  default: null },
  initialMode: { type: String,  default: 'child' },
})
const emit = defineEmits(['update:modelValue'])
const treeListStore = useTreeListStore()
const dateCalendar = computed(() => treeListStore.activeDateCalendar)

const {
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
  parentRole,
  canAddSibling,
  existingCoParent,
  parentCandidates,
  isExistingParentPick,
  creatingExternalParent,
  canPickMainline,
  Gender,
  affiliationOptions,
  needSelectOtherParent,
  isNewOtherParent,
  contextInfo,
  dialogTitle,
  switchMode,
  onModeTabClick,
  onClosed,
  handleSubmit,
} = useQuickAddDialog({
  getAnchorMember: () => props.anchorMember,
  getInitialMode: () => props.initialMode,
  getVisible: toRef(props, 'modelValue'),
  close: (v) => emit('update:modelValue', v),
})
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
.qa-field-hint {
  width: 100%;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--gm-text-muted, #888);
}

.qa-blocked {
  padding: 20px 0;
}

/* 阻断提示 */
.qa-block-tip {
  display: flex;
  align-items: center;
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
.qa-block-tip .el-icon { flex-shrink: 0; }
</style>
