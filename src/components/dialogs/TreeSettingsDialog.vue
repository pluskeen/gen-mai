<template>
  <el-dialog
    :model-value="modelValue"
    title="编辑族谱"
    width="440px"
    align-center
    :close-on-click-modal="false"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <el-form label-width="88px" @submit.prevent>
      <el-form-item label="族谱名称" required :error="nameTaken ? '已有同名族谱，请换一个名称' : ''">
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
      <el-form-item label="婚姻制度">
        <el-radio-group v-model="marriagePolicy">
          <el-radio-button value="plural">多段婚姻并存</el-radio-button>
          <el-radio-button value="monogamy">仅一段存续</el-radio-button>
        </el-radio-group>
        <p class="ts-hint">
          「多段并存」允许同一人同时有多段存续婚姻和非婚伴侣；
          「仅一段存续」按现行法律限制，新增婚姻前须先将旧婚姻标为离婚。
        </p>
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
import { computed, ref, watch } from "vue";
import { useTreeListStore } from "../../stores/treeListStore.js";

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeId: { type: String, default: "" },
  treeName: { type: String, default: "" },
  dateCalendar: { type: String, default: "solar" },
  marriagePolicy: { type: String, default: "plural" },
  /** 未归属账号的草稿树没有云端唯一性要求 */
  ownerUserId: { type: String, default: null },
});
const emit = defineEmits(["update:modelValue", "save"]);

const treeListStore = useTreeListStore();
const name = ref("");
const dateCalendar = ref("solar");
const marriagePolicy = ref("plural");

/** 实时判重：改了名字立刻能看出来，不用等点保存 */
const nameTaken = computed(() => {
  const trimmed = name.value.trim();
  if (!trimmed || trimmed === props.treeName) return false;
  return treeListStore.hasTreeNameConflict(trimmed, {
    excludeId: props.treeId,
    ownerUserId: props.ownerUserId || undefined,
  });
});

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return;
    name.value = props.treeName || "";
    dateCalendar.value = props.dateCalendar === "lunar" ? "lunar" : "solar";
    marriagePolicy.value = props.marriagePolicy === "monogamy" ? "monogamy" : "plural";
  },
);

function handleSave() {
  const trimmed = name.value.trim();
  if (!trimmed) {
    ElMessage.warning("名称不能为空");
    return;
  }
  if (nameTaken.value) {
    ElMessage.warning(`已有同名族谱「${trimmed}」，请换一个名称`);
    return;
  }
  emit("save", {
    treeId: props.treeId,
    name: trimmed,
    dateCalendar: dateCalendar.value,
    marriagePolicy: marriagePolicy.value,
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
