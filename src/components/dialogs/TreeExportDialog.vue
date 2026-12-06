<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="(v) => emit('update:modelValue', v)"
    title="导出"
    width="380px"
    align-center
  >
    <div class="export-dialog-body">
      <p v-if="treeName" class="export-tree-name">「{{ treeName }}」</p>

      <p v-if="isEmpty" class="export-hint export-hint-warn">
        当前族谱还没有成员，请先添加人物后再导出数据或生成海报。
      </p>

      <div class="export-mode-tabs" role="tablist">
        <button
          type="button"
          class="export-mode-tab"
          role="tab"
          :aria-selected="mode === 'json'"
          :class="{ 'is-on': mode === 'json' }"
          :disabled="isEmpty"
          :title="isEmpty ? '族谱为空，无法导出' : ''"
          @click="!isEmpty && (mode = 'json')"
        >
          <span class="export-mode-title">数据备份</span>
          <span class="export-mode-desc">{{ isEmpty ? '需先添加成员' : 'JSON 文件，可再导入' }}</span>
        </button>
        <button
          type="button"
          class="export-mode-tab"
          role="tab"
          :aria-selected="mode === 'poster'"
          :class="{ 'is-on': mode === 'poster' }"
          :disabled="!canExportPoster"
          :title="posterDisabledTitle"
          @click="canExportPoster && (mode = 'poster')"
        >
          <span class="export-mode-title">海报图片</span>
          <span class="export-mode-desc">{{ posterModeDesc }}</span>
        </button>
      </div>

      <template v-if="!isEmpty && mode === 'json'">
        <p class="export-hint">
          将成员与关系导出为 JSON，适合备份；可用「导入」恢复。
        </p>
      </template>

      <template v-else-if="!isEmpty && mode === 'poster'">
        <div class="export-config-row">
          <span class="export-cfg-label">分辨率</span>
          <el-radio-group v-model="resolution" size="small">
            <el-radio-button value="2x">高清</el-radio-button>
            <el-radio-button value="3x">超清</el-radio-button>
          </el-radio-group>
        </div>
        <el-checkbox v-model="hideAvatars">隐藏头像（用姓名首字代替）</el-checkbox>
        <el-checkbox v-model="includeSensitiveTags">
          包含「庶出 / 非婚生」标签（默认不导出）
        </el-checkbox>
      </template>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)" :disabled="exporting">取消</el-button>
      <el-button
        type="primary"
        :loading="exporting"
        :disabled="!canConfirm"
        :title="canConfirm ? '' : (isEmpty ? '族谱为空，无法导出' : '请先切换到该族谱后再导出海报')"
        @click="handleConfirm"
      >
        {{ confirmLabel }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, ref, watch } from "vue";

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeName: { type: String, default: "" },
  /** 无成员时禁止数据备份与海报 */
  isEmpty: { type: Boolean, default: false },
  /** 海报依赖当前画布，仅活动且非空族谱可导出 */
  canExportPoster: { type: Boolean, default: true },
});
const emit = defineEmits(["update:modelValue", "confirm"]);

const mode = ref("json");
const resolution = ref("2x");
const hideAvatars = ref(false);
const includeSensitiveTags = ref(false);
const exporting = ref(false);

const posterDisabledTitle = computed(() => {
  if (props.isEmpty) return "族谱为空，无法导出海报";
  if (!props.canExportPoster) return "请先切换到该族谱后再导出海报";
  return "";
});

const posterModeDesc = computed(() => {
  if (props.isEmpty) return "需先添加成员";
  if (!props.canExportPoster) return "需先切换到该族谱";
  return "导出当前画布 PNG";
});

const canConfirm = computed(() => {
  if (props.isEmpty || exporting.value) return false;
  if (mode.value === "poster") return props.canExportPoster;
  return true;
});

const confirmLabel = computed(() => {
  if (exporting.value) return "导出中…";
  return mode.value === "json" ? "导出数据" : "导出海报";
});

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return;
    mode.value = props.canExportPoster ? "poster" : "json";
    resolution.value = "2x";
    hideAvatars.value = false;
    includeSensitiveTags.value = false;
    exporting.value = false;
  },
);

watch(
  () => [props.canExportPoster, props.isEmpty],
  ([ok, empty]) => {
    if ((empty || !ok) && mode.value === "poster") mode.value = "json";
  },
);

function handleConfirm() {
  if (!canConfirm.value) return;
  exporting.value = true;
  const done = () => {
    exporting.value = false;
    emit("update:modelValue", false);
  };
  if (mode.value === "json") {
    emit("confirm", { type: "json", done });
    return;
  }
  emit("confirm", {
    type: "poster",
    resolution: resolution.value,
    hideAvatars: hideAvatars.value,
    includeSensitiveTags: includeSensitiveTags.value,
    done,
  });
}
</script>

<style scoped>
.export-dialog-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.export-tree-name {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-text-primary, #3a3832);
}
.export-mode-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.export-mode-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(200, 196, 188, 0.75);
  background: rgba(255, 252, 246, 0.7);
  cursor: pointer;
  text-align: left;
  transition:
    border-color 0.15s,
    background 0.15s,
    box-shadow 0.15s;
}
.export-mode-tab:hover:not(:disabled) {
  border-color: rgba(74, 124, 87, 0.45);
  background: rgba(89, 140, 100, 0.06);
}
.export-mode-tab.is-on {
  border-color: rgba(74, 124, 87, 0.7);
  background: rgba(89, 140, 100, 0.12);
  box-shadow: inset 0 0 0 1px rgba(74, 124, 87, 0.15);
}
.export-mode-tab:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.export-mode-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-text-primary, #3a3832);
}
.export-mode-desc {
  font-size: 11px;
  line-height: 1.35;
  color: var(--gm-text-muted, #7a756c);
}
.export-hint {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(200, 196, 188, 0.7);
  background: rgba(249, 244, 234, 0.9);
  color: var(--gm-text-secondary, #5c574f);
  font-size: 12px;
  line-height: 1.55;
}
.export-hint-warn {
  border-color: rgba(196, 140, 60, 0.45);
  background: rgba(255, 244, 220, 0.95);
  color: #8a5a18;
}
.export-config-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.export-cfg-label {
  font-size: 12px;
  color: var(--gm-text-muted);
  min-width: 48px;
}
</style>
