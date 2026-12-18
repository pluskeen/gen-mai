<template>
  <div class="cal-date-field" :class="{ 'is-disabled': disabled }">
    <div class="cal-date-row">
      <el-radio-group
        v-model="calendar"
        size="small"
        class="cal-date-switch"
        :disabled="disabled"
        @change="onCalendarChange"
      >
        <el-radio-button value="solar">公历</el-radio-button>
        <el-radio-button value="lunar">农历</el-radio-button>
      </el-radio-group>

      <el-date-picker
        v-if="calendar === 'solar'"
        class="cal-date-picker"
        :model-value="modelValue || null"
        type="date"
        value-format="YYYY-MM-DD"
        :placeholder="placeholder"
        :disabled="disabled"
        :clearable="false"
        @update:model-value="onSolarPick"
      />

      <div v-else class="cal-lunar-row">
        <el-input-number
          :model-value="lunarYear"
          :min="LUNAR_YEAR_MIN"
          :max="LUNAR_YEAR_MAX"
          :step="1"
          :controls="false"
          placeholder="年"
          :disabled="disabled"
          class="cal-lunar-year"
          @update:model-value="onLunarYear"
        />
        <el-select
          :model-value="lunarMonth"
          placeholder="月"
          :disabled="disabled || !lunarYear"
          class="cal-lunar-month"
          @update:model-value="onLunarMonth"
        >
          <el-option
            v-for="m in monthOptions"
            :key="m.value"
            :label="m.label"
            :value="m.value"
          />
        </el-select>
        <el-select
          :model-value="lunarDay"
          placeholder="日"
          :disabled="disabled || !lunarYear || lunarMonth == null"
          class="cal-lunar-day"
          @update:model-value="onLunarDay"
        >
          <el-option
            v-for="d in dayOptions"
            :key="d.value"
            :label="d.label"
            :value="d.value"
          />
        </el-select>
      </div>

      <el-button
        v-if="clearable && (modelValue || lunarText) && !disabled"
        link
        type="info"
        size="small"
        class="cal-date-clear"
        @click="clear"
      >
        清除
      </el-button>
    </div>

    <p v-if="hintText" class="cal-hint">{{ hintText }}</p>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import {
  getLunarDayOptions,
  getLunarMonthOptions,
  LUNAR_YEAR_MAX,
  LUNAR_YEAR_MIN,
  lunarPartsToSolarYmd,
  solarToLunarParts,
  solarToLunarText,
} from "../../utils/lunarDate";

const props = defineProps({
  modelValue: { type: String, default: "" },
  /** 农历原文兜底，如「丁巳年腊月十六」 */
  lunarText: { type: String, default: "" },
  /** 打开时默认历法：solar | lunar */
  defaultCalendar: { type: String, default: "solar" },
  disabled: { type: Boolean, default: false },
  clearable: { type: Boolean, default: true },
  placeholder: { type: String, default: "选择日期" },
});
const emit = defineEmits(["update:modelValue", "update:lunarText"]);

const calendar = ref(props.defaultCalendar === "lunar" ? "lunar" : "solar");
const lunarYear = ref(null);
const lunarMonth = ref(null);
const lunarDay = ref(null);

const monthOptions = computed(() =>
  lunarYear.value ? getLunarMonthOptions(lunarYear.value) : [],
);
const dayOptions = computed(() =>
  lunarYear.value != null && lunarMonth.value != null
    ? getLunarDayOptions(lunarYear.value, lunarMonth.value)
    : [],
);

const hintText = computed(() => {
  if (!props.modelValue) {
    return props.lunarText ? `农历原文：${props.lunarText}` : "";
  }
  const parts = solarToLunarParts(props.modelValue);
  if (!parts) return props.lunarText ? `农历原文：${props.lunarText}` : "";
  if (calendar.value === "solar") return `农历：${parts.text}`;
  return `公历：${props.modelValue}`;
});

function syncLunarFromSolar(solarYmd) {
  const parts = solarToLunarParts(solarYmd);
  if (!parts) {
    lunarYear.value = null;
    lunarMonth.value = null;
    lunarDay.value = null;
    return null;
  }
  lunarYear.value = parts.year;
  lunarMonth.value = parts.month;
  lunarDay.value = parts.day;
  return parts;
}

function emitLunarText(text) {
  emit("update:lunarText", text || "");
}

watch(
  () => props.defaultCalendar,
  (v) => {
    calendar.value = v === "lunar" ? "lunar" : "solar";
  },
);

watch(
  () => props.modelValue,
  (v) => {
    if (v) {
      const parts = syncLunarFromSolar(v);
      // 无原文时用换算结果兜底写入，便于展示与导出
      if (parts && !props.lunarText) emitLunarText(parts.text);
    } else if (!(calendar.value === "lunar" && lunarYear.value)) {
      lunarYear.value = null;
      lunarMonth.value = null;
      lunarDay.value = null;
    }
  },
  { immediate: true },
);

function emitSolar(ymd) {
  emit("update:modelValue", ymd || "");
}

function onSolarPick(v) {
  const ymd = v || "";
  emitSolar(ymd);
  emitLunarText(ymd ? solarToLunarText(ymd) : "");
}

function onCalendarChange() {
  if (props.modelValue) syncLunarFromSolar(props.modelValue);
}

function commitLunar() {
  if (lunarYear.value == null || lunarMonth.value == null || lunarDay.value == null) {
    return;
  }
  const maxDay = dayOptions.value.length;
  if (lunarDay.value > maxDay) lunarDay.value = maxDay;
  const ymd = lunarPartsToSolarYmd(lunarYear.value, lunarMonth.value, lunarDay.value);
  const parts = ymd ? solarToLunarParts(ymd) : null;
  if (ymd) emitSolar(ymd);
  emitLunarText(parts?.text || "");
}

function onLunarYear(y) {
  if (y == null || y === "") {
    lunarYear.value = null;
    return;
  }
  lunarYear.value = Number(y);
  const months = getLunarMonthOptions(lunarYear.value);
  if (!months.some((m) => m.value === lunarMonth.value)) {
    lunarMonth.value = months[0]?.value ?? null;
  }
  if (lunarDay.value == null) lunarDay.value = 1;
  commitLunar();
}

function onLunarMonth(m) {
  lunarMonth.value = m;
  const days = getLunarDayOptions(lunarYear.value, m);
  if (!days.some((d) => d.value === lunarDay.value)) {
    lunarDay.value = days[0]?.value ?? null;
  }
  commitLunar();
}

function onLunarDay(d) {
  lunarDay.value = d;
  commitLunar();
}

function clear() {
  lunarYear.value = null;
  lunarMonth.value = null;
  lunarDay.value = null;
  emitSolar("");
  emitLunarText("");
}
</script>

<style scoped>
.cal-date-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
}
.cal-date-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
}
.cal-date-switch {
  flex: 0 0 auto;
}
.cal-date-picker {
  flex: 1 1 auto;
  min-width: 0;
  width: auto !important;
}
.cal-lunar-row {
  display: flex;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
}
.cal-lunar-year {
  flex: 1.05 1 0;
  width: auto !important;
  min-width: 0;
}
.cal-lunar-month,
.cal-lunar-day {
  flex: 1 1 0;
  min-width: 0;
}
.cal-date-clear {
  flex: 0 0 auto;
  margin-left: auto;
}
.cal-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--gm-text-muted, #7a756c);
}
.cal-date-field.is-disabled {
  opacity: 0.65;
}
</style>
