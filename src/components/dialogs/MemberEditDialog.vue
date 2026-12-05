<template>
  <el-dialog
    :model-value="modelValue"
    title="修改资料"
    width="600px"
    draggable
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="resetForm"
  >
    <el-form
      v-if="formData"
      ref="formRef"
      :model="formData"
      :rules="rules"
      label-width="85px"
    >
      <!-- 基本信息 -->
      <div class="section-title">基本信息</div>
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="姓名" prop="name">
            <el-input v-model="formData.name" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="性别" prop="gender">
            <el-radio-group v-model="formData.gender">
              <el-radio :value="Gender.MALE">男</el-radio>
              <el-radio :value="Gender.FEMALE">女</el-radio>
            </el-radio-group>
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="24">
          <el-form-item label="出生日期">
            <CalendarDateField
              v-model="formData.birthDate"
              v-model:lunar-text="formData.birthDateLunar"
              :default-calendar="dateCalendar"
              placeholder="选择出生日期"
            />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="是否去世">
            <el-radio-group v-model="formData.isDeceased">
              <el-radio :value="true">是</el-radio>
              <el-radio :value="false">否</el-radio>
            </el-radio-group>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row v-if="formData.isDeceased" :gutter="16">
        <el-col :span="24">
          <el-form-item label="去世日期">
            <div class="death-date-row">
              <el-checkbox
                v-model="deathUnknown"
                label="未知"
                style="white-space: nowrap; flex-shrink: 0"
              />
              <CalendarDateField
                v-model="formData.deathDate"
                v-model:lunar-text="formData.deathDateLunar"
                :default-calendar="dateCalendar"
                placeholder="选择去世日期"
                :disabled="deathUnknown"
              />
            </div>
          </el-form-item>
        </el-col>
      </el-row>

      <el-row :gutter="16">
        <el-col :span="24">
          <el-form-item label="头像">
            <div style="display: flex; align-items: center; gap: 12px">
              <el-avatar :size="46" :src="formData.avatar">
                {{ formData.name?.charAt(0) }}
              </el-avatar>
              <el-input
                v-model="formData.avatar"
                placeholder="头像图片 URL"
                style="flex: 1"
              />
            </div>
          </el-form-item>
        </el-col>
      </el-row>

      <!-- 联系方式 -->
      <div class="section-title">联系方式</div>
      <el-form-item label="手机号">
        <div class="phone-list">
          <div v-for="(p, idx) in phones" :key="idx" class="phone-row">
            <el-input v-model="phones[idx]" placeholder="请输入手机号" />
            <el-button
              type="danger"
              link
              :disabled="phones.length === 1"
              @click="phones.splice(idx, 1)"
              ><el-icon><Delete /></el-icon
            ></el-button>
          </div>
        </div>
        <el-button type="primary" link size="small" @click="phones.push('')">
          <el-icon><Plus /></el-icon> 添加手机号
        </el-button>
      </el-form-item>

      <!-- 其他 -->
      <div class="section-title">其他</div>
      <el-form-item label="备注">
        <el-input
          v-model="formData.notes"
          type="textarea"
          :rows="3"
          placeholder="备注信息"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" @click="handleSave">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage, ElMessageBox } from "element-plus";
import { computed, ref, watch } from "vue";
import { Gender } from "../../config/relationTypes";
import { useTreeListStore } from "../../stores/treeListStore";
import { useTreeStore } from "../../stores/treeStore";
import CalendarDateField from "../forms/CalendarDateField.vue";

const props = defineProps({
  modelValue: Boolean,
  member: Object,
});

const emit = defineEmits(["update:modelValue", "saved"]);

const treeStore = useTreeStore();
const treeListStore = useTreeListStore();
const dateCalendar = computed(() => treeListStore.activeDateCalendar);
const formRef = ref(null);
const formData = ref(null);
const phones = ref([""]);
const deathUnknown = ref(false);

watch(deathUnknown, (val) => {
  if (val && formData.value) {
    formData.value.deathDate = "";
    formData.value.deathDateLunar = "";
  }
});

const rules = {
  name: [{ required: true, message: "请输入姓名", trigger: "blur" }],
};

watch(
  () => [props.member, props.modelValue],
  ([val, visible]) => {
    if (visible && val) {
      formData.value = {
        ...val,
        birthDateLunar: val.birthDateLunar ?? "",
        deathDateLunar: val.deathDateLunar ?? "",
      };
      phones.value = (val.phones?.length ? val.phones : [""]).map(
        (p) => p ?? "",
      );
      deathUnknown.value = !!val.isDeceased && !val.deathDate;
    }
  },
  { immediate: true },
);

function resetForm() {
  formData.value = null;
  phones.value = [""];
  deathUnknown.value = false;
}

async function handleSave() {
  try {
    await formRef.value.validate();
    if (!formData.value.birthDate) {
      await ElMessageBox.confirm(
        '未填写出生日期将影响称呼的推导精度，确定继续？',
        '出生日期未填写',
        { confirmButtonText: '继续', cancelButtonText: '去填写', type: 'warning' }
      )
    }
    formData.value.phones = phones.value.filter((p) => p.trim());
    if (!formData.value.phones.length) formData.value.phones = [];
    // 未去世时清空去世日期；未知日期也清空
    if (!formData.value.isDeceased) {
      formData.value.deathDate = "";
      formData.value.deathDateLunar = "";
    }
    if (deathUnknown.value) {
      formData.value.deathDate = "";
      formData.value.deathDateLunar = "";
    }
    if (!formData.value.birthDate) formData.value.birthDateLunar = "";
    await treeStore.updateMember(formData.value.id, formData.value);
    emit("saved");
    emit("update:modelValue", false);
    ElMessage.success("保存成功");
  } catch (e) {
    if (e !== false) ElMessage.error("保存失败");
  }
}
</script>

<style scoped>
.phone-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  margin-bottom: 8px;
}

.phone-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.phone-row .el-input {
  flex: 1;
}

.section-title {
  font-size: 13px;
  color: #888;
  margin: 4px 0 14px;
  padding-left: 2px;
  border-left: 3px solid var(--el-color-primary);
  padding-left: 8px;
}

.death-date-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
}
</style>
