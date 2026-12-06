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
      <el-form-item label="称谓" prop="childType">
        <el-radio-group v-model="form.childType">
          <el-radio-button :value="RelationType.SON">儿子</el-radio-button>
          <el-radio-button :value="RelationType.DAUGHTER">女儿</el-radio-button>
          <el-radio-button :value="RelationType.ADOPTED_SON">养子</el-radio-button>
          <el-radio-button :value="RelationType.ADOPTED_DAUGHTER">养女</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="出生日期">
        <CalendarDateField v-model="form.birthDate" v-model:lunar-text="form.birthDateLunar" :default-calendar="dateCalendar" placeholder="选择出生日期" />
      </el-form-item>
      <el-form-item label="死亡日期">
        <CalendarDateField v-model="form.deathDate" v-model:lunar-text="form.deathDateLunar" :default-calendar="dateCalendar" placeholder="选择死亡日期" />
      </el-form-item>
      <!-- 另一方父/母：从已有配偶 / 伴侣中选，或标「不详」、当场新建；多段时必填 -->
      <el-form-item
        v-if="otherParentOptions.length > 0 || !anchorMember?.isSpouseMember"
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
            :label="`${m.spouseName}（${m.kindLabel ? m.kindLabel + '·' : ''}${m.statusText}）`"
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
        <el-form-item v-if="form.newParentUnion === 'marriage'" label="名分">
          <el-select v-model="form.newParentKind" style="width:100%">
            <el-option value="auto" label="自动（按婚序）" />
            <el-option v-for="o in newParentKindOptions" :key="o.value" :value="o.value" :label="o.label" />
          </el-select>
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
          <CalendarDateField v-model="form.birthDate" v-model:lunar-text="form.birthDateLunar" :default-calendar="dateCalendar" placeholder="选择出生日期" />
        </el-form-item>
        <el-form-item label="死亡日期">
          <CalendarDateField v-model="form.deathDate" v-model:lunar-text="form.deathDateLunar" :default-calendar="dateCalendar" placeholder="选择死亡日期" />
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
          <CalendarDateField v-model="form.birthDate" v-model:lunar-text="form.birthDateLunar" :default-calendar="dateCalendar" placeholder="选择出生日期" />
        </el-form-item>
        <el-form-item label="死亡日期">
          <CalendarDateField v-model="form.deathDate" v-model:lunar-text="form.deathDateLunar" :default-calendar="dateCalendar" placeholder="选择死亡日期" />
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
        <div class="qa-marriages-header">已有婚姻 / 伴侣记录</div>
        <div
          v-for="(m, idx) in existingMarriages"
          :key="m.id"
          class="qa-marriage-row"
        >
          <span class="qa-marriage-num">第 {{ idx + 1 }} 段</span>
          <span class="qa-marriage-name">{{ m.spouseName }}</span>
          <el-tag v-if="m.kindLabel" size="small" effect="plain" class="qa-marriage-kind">{{ m.kindLabel }}</el-tag>
          <span v-if="m.spouseBirthDate" class="qa-marriage-birth">{{ m.spouseBirthDate }}</span>
          <span v-else class="qa-marriage-birth"></span>
          <span v-if="m.isPartner" class="qa-marriage-status qa-marriage-status--partner qa-marriage-status--static">非婚伴侣</span>
          <el-tooltip v-else content="点击切换婚姻状态" placement="top" :show-after="300">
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
          <CalendarDateField v-model="form.birthDate" v-model:lunar-text="form.birthDateLunar" :default-calendar="dateCalendar" placeholder="选择出生日期" />
        </el-form-item>
        <el-form-item label="死亡日期">
          <CalendarDateField v-model="form.deathDate" v-model:lunar-text="form.deathDateLunar" :default-calendar="dateCalendar" placeholder="选择死亡日期" />
        </el-form-item>
        <el-form-item label="结合方式">
          <el-radio-group v-model="form.unionMode">
            <el-radio-button value="marriage">婚姻</el-radio-button>
            <el-radio-button value="partner">非婚伴侣</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <template v-if="form.unionMode === 'marriage'">
          <el-form-item label="名分">
            <el-select v-model="form.marriageKind" style="width:100%">
              <el-option value="auto" label="自动（第一段为原配/正室，其后为继室/后夫）" />
              <el-option
                v-for="o in spouseKindOptions"
                :key="o.value"
                :value="o.value"
                :label="o.label"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="婚姻状态" prop="marriageStatus">
            <el-radio-group v-model="form.marriageStatus">
              <el-radio-button value="active">婚姻存续</el-radio-button>
              <el-radio-button value="divorced">已离婚</el-radio-button>
            </el-radio-group>
          </el-form-item>
        </template>
        <div v-else class="qa-block-tip qa-block-tip--info">
          <el-icon><InfoFilled /></el-icon>
          非婚伴侣不算婚姻，可作为非婚生子女的父母，不受「只允许一段存续婚姻」限制。
        </div>
        <!-- 阻断提示（仅「仅一段存续」族谱） -->
        <div
          v-if="form.unionMode === 'marriage' && activeMarriageBlocked && form.marriageStatus === 'active'"
          class="qa-block-tip"
        >
          <el-icon><WarningFilled /></el-icon>
          当前已有存续婚姻（{{ activeSpouseNames }}），本族谱设置为只允许一段存续婚姻。请先将现有婚姻标为离婚，或在族谱设置中改为「多段婚姻并存」。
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
import { computed, toRef } from 'vue'
import CalendarDateField from '../forms/CalendarDateField.vue'
import { formatDateWithLunar } from '../../utils/lunarDate'
import { useTreeListStore } from '../../stores/treeListStore'
import { Gender, RelationType } from '../../config/relationTypes'
import { NEW_PARENT, UNKNOWN_PARENT, useQuickAddDialog } from '../../composables/useQuickAddDialog'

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
  rulesSpouse,
  alreadyHasFather,
  alreadyHasMother,
  parentBothExist,
  canAddSibling,
  existingMarriages,
  activeMarriageBlocked,
  activeSpouseNames,
  spouseKindOptions,
  otherParentOptions,
  needSelectOtherParent,
  isNewOtherParent,
  newParentKindOptions,
  contextInfo,
  dialogTitle,
  toggleMarriageStatus,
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
.qa-marriage-status--partner {
  color: #8a6d3b;
  background: rgba(138,109,59,0.08);
  border-color: rgba(138,109,59,0.3);
}
.qa-marriage-status--static { cursor: default; }
.qa-marriage-status--static:hover { opacity: 1; box-shadow: none; }
.qa-marriage-kind { flex-shrink: 0; }
.qa-block-tip--info {
  color: #5b6b78;
  background: rgba(92,122,140,0.08);
  border-color: rgba(92,122,140,0.25);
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
