<template>
  <el-dialog
    :model-value="modelValue"
    title="编辑族谱"
    width="400px"
    align-center
    :close-on-click-modal="false"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <el-form label-width="88px" @submit.prevent>
      <el-form-item label="族谱名称" required>
        <el-input
          v-model="name"
          maxlength="40"
          placeholder="请输入族谱名称"
          @keydown.enter.prevent="handleSave"
        />
      </el-form-item>
      <el-form-item label="日期偏好">
        <el-radio-group v-model="dateCalendar">
          <el-radio-button value="solar">默认公历</el-radio-button>
          <el-radio-button value="lunar">默认农历</el-radio-button>
        </el-radio-group>
        <p class="ts-hint">录入成员日期时默认使用该历法，仍可随时切换。</p>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" @click="handleSave">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage } from "element-plus";
import { ref, watch } from "vue";

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeId: { type: String, default: "" },
  treeName: { type: String, default: "" },
  dateCalendar: { type: String, default: "solar" },
});
const emit = defineEmits(["update:modelValue", "save"]);

const name = ref("");
const dateCalendar = ref("solar");

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return;
    name.value = props.treeName || "";
    dateCalendar.value = props.dateCalendar === "lunar" ? "lunar" : "solar";
  },
);

function handleSave() {
  const trimmed = name.value.trim();
  if (!trimmed) {
    ElMessage.warning("名称不能为空");
    return;
  }
  emit("save", {
    treeId: props.treeId,
    name: trimmed,
    dateCalendar: dateCalendar.value,
  });
  emit("update:modelValue", false);
}
</script>

<style scoped>
.ts-hint {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--gm-text-muted, #7a756c);
}
</style>
