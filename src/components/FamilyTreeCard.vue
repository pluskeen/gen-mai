<template>
  <div
    class="ft-card"
    :class="[
      card.gender,
      {
        'is-current': card.isCurrent,
        'is-deceased': card.isDeceased,
        'is-selected': selectMode && selected,
        'is-path-node': isPathNode,
        'has-kinship': showKinship,
      },
    ]"
    :style="{
      '--card-fill': card.fill,
      '--card-stroke': card.stroke,
      '--card-accent': card.accent,
      '--avatar-fill': card.avatarFill,
      '--name-fill': card.nameFill,
    }"
    @click.stop="onClick"
    @contextmenu.prevent="emit('contextmenu', $event, card)"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @pointerleave="onPointerUp"
    @mouseenter="emit('hover', card.id)"
    @mouseleave="emit('hover-end')"
  >
    <div
      v-if="selectMode"
      class="ft-select-check"
      :class="{ 'is-checked': selected }"
      @click.stop="emit('toggle-select', card.id)"
    />
    <div class="ft-avatar">
      <img v-if="card.avatar" :src="card.avatar" class="ft-avatar-img" :alt="card.name" />
      <span v-else class="ft-avatar-text">{{ card.name?.charAt(0) }}</span>
    </div>
    <div class="ft-card-name">{{ card.name }}</div>
    <template v-if="chrome !== 'minimal'">
      <div v-if="card.isCurrent" class="ft-card-kinship">本人</div>
      <div v-else-if="kinshipEntry?.title" class="ft-card-kinship">
        <div v-for="(t, i) in kinshipEntry.title.split(' / ')" :key="i">{{ t }}</div>
        <div v-if="visibleTags.length" class="ft-kinship-tags" :title="visibleTags.map((t) => t.text).join('·')">
          <span
            v-for="t in visibleTags"
            :key="t.text"
            class="ft-tag"
            :class="{ 'ft-tag-sensitive': t.sensitive }"
          >{{ t.text }}</span>
        </div>
      </div>
      <div
        v-else-if="isKinshipLoading && kinshipEntry == null"
        class="ft-card-kinship ft-card-kinship--loading"
      >
        <span class="ft-kinship-dot" /><span class="ft-kinship-dot" /><span class="ft-kinship-dot" />
      </div>
      <div
        v-else-if="kinshipEntry"
        class="ft-card-kinship ft-card-kinship--unknown"
        :title="kinshipHint(kinshipEntry)"
      >—</div>
    </template>
    <div v-else-if="card.isCurrent" class="ft-card-kinship">本人</div>
    <!-- 角标：精简模式隐藏婚次，保留本人印 / 领 / 故 -->
    <div v-if="card.isCurrent" class="ft-seal" title="本人">本</div>
    <div
      v-if="card.spouseBadge && chrome !== 'minimal'"
      class="ft-badge ft-badge-marriage"
      :class="{ 'ft-badge-partner': card.isPartner }"
    >{{ card.spouseBadge }}</div>
    <div v-if="card.isAdopted" class="ft-badge ft-badge-adopted">领</div>
    <div
      v-if="card.isDeceased"
      class="ft-badge ft-badge-deceased"
      :title="card.deathDate || card.deathDateLunar ? '卒：' + formatDateWithLunar(card.deathDate, { lunarText: card.deathDateLunar }) : '已故'"
    >故</div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount } from "vue";
import { formatDateWithLunar } from "../utils/lunarDate";

const props = defineProps({
  card: { type: Object, required: true },
  selectMode: { type: Boolean, default: false },
  selected: { type: Boolean, default: false },
  isPathNode: { type: Boolean, default: false },
  kinshipEntry: { type: Object, default: null },
  isKinshipLoading: { type: Boolean, default: false },
  chrome: { type: String, default: "full" },
  /** 是否展示敏感标签（庶出 / 非婚生）；分享页、导出默认不展示 */
  showSensitiveTags: { type: Boolean, default: false },
});
const emit = defineEmits(["click", "contextmenu", "hover", "hover-end", "toggle-select"]);

/** 称谓标签（同父异母 / 侧室 …）；敏感标签按开关过滤 */
const visibleTags = computed(() =>
  (props.kinshipEntry?.tags ?? []).filter((t) => !t.sensitive || props.showSensitiveTags),
);

/** 是否展示称谓行：无称谓时头像+名字居中，有称谓时上移腾位 */
const showKinship = computed(() => {
  if (props.card.isCurrent) return true;
  if (props.chrome === "minimal") return false;
  if (props.kinshipEntry?.title) return true;
  if (props.isKinshipLoading && props.kinshipEntry == null) return true;
  if (props.kinshipEntry) return true;
  return false;
});

const LONG_PRESS_MS = 480;
const MOVE_CANCEL_PX = 8;

let pressTimer = null;
let pressOrigin = null;
let longPressFired = false;

function clearPress() {
  if (pressTimer) {
    clearTimeout(pressTimer);
    pressTimer = null;
  }
  pressOrigin = null;
}

function onPointerDown(e) {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  // 仅触控/笔触发长按；鼠标继续用右键
  if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
  longPressFired = false;
  pressOrigin = { x: e.clientX, y: e.clientY };
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    pressTimer = null;
    longPressFired = true;
    emit(
      "contextmenu",
      { clientX: e.clientX, clientY: e.clientY, preventDefault() {} },
      props.card,
    );
  }, LONG_PRESS_MS);
}

function onPointerMove(e) {
  if (!pressOrigin) return;
  if (
    Math.abs(e.clientX - pressOrigin.x) > MOVE_CANCEL_PX ||
    Math.abs(e.clientY - pressOrigin.y) > MOVE_CANCEL_PX
  ) {
    clearPress();
  }
}

function onPointerUp() {
  clearPress();
}

function onClick(e) {
  if (longPressFired) {
    longPressFired = false;
    e.preventDefault?.();
    return;
  }
  emit("click", props.card);
}

function kinshipHint(entry) {
  if (entry?.unreachableReason) return entry.unreachableReason;
  if (entry?.fixSummary && entry.fixSummary !== "无") return entry.formSummary;
  return "暂无可用称呼（可能无关系路径、缺生日或超出词库）";
}

onBeforeUnmount(clearPress);
</script>

<style scoped>
/* ── 成员卡片（宣纸底 + 左侧性别色条） ── */
.ft-card {
  position: relative;
  width: var(--card-w, 88px);
  height: var(--card-h, 120px);
  border-radius: 8px;
  background: var(--card-fill, var(--gm-paper, #f3eee4));
  /* 性别色直接作为左边框，避免 ::before 色条与边框在缩放时错位 */
  border: 1px solid var(--card-stroke, var(--gm-border, #c4b9a8));
  border-left: 3px solid var(--card-accent, var(--gm-male-accent, #4a6a7c));
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  /* 无称谓：放大头像+名字并垂直居中；有称谓：缩回并上移腾位 */
  --ft-avatar-size: 52px;
  --ft-name-size: 14px;
  --ft-avatar-glyph: 19px;
  --ft-body-h: 80px; /* avatar 52 + name mt 8 + name ~20 */
  --ft-card-ease: cubic-bezier(0.22, 1, 0.36, 1);
  --ft-card-dur: 0.36s;
  padding-top: max(12px, calc((var(--card-h, 120px) - 2px - var(--ft-body-h)) / 2));
  cursor: pointer;
  box-shadow: var(--gm-shadow-sm, 0 1px 6px rgba(50, 42, 30, 0.07));
  overflow: visible;
  transition:
    box-shadow 0.15s,
    border-color 0.15s,
    padding-top var(--ft-card-dur) var(--ft-card-ease);
}
.ft-card.has-kinship {
  --ft-avatar-size: 44px;
  --ft-name-size: 12px;
  --ft-avatar-glyph: 16px;
  --ft-body-h: 69px;
  padding-top: 12px;
}
.ft-card:hover {
  box-shadow: var(--gm-shadow-md, 0 3px 14px rgba(50, 42, 30, 0.11));
}
.ft-card.is-current {
  border-color: var(--gm-cinnabar, #a63d32);
  border-left-color: var(--gm-cinnabar, #a63d32);
  border-left-width: 3px;
  box-shadow: 0 0 0 1px var(--gm-cinnabar-soft, rgba(166, 61, 50, 0.12));
}
.ft-card.is-deceased {
  opacity: 0.72;
  filter: saturate(0.72);
}
.ft-card.is-selected {
  outline: 2px solid var(--gm-male, #3f5c6e);
  outline-offset: 1px;
  background: var(--gm-male-bg, #e8ece8);
}

/* ── 批量选择勾选框 ── */
.ft-select-check {
  position: absolute;
  top: -8px;
  right: -8px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1.5px solid var(--gm-border, #c4b9a8);
  background: var(--gm-paper, #f3eee4);
  z-index: 10;
  cursor: pointer;
  box-sizing: border-box;
}
.ft-select-check.is-checked {
  background: var(--gm-male, #3f5c6e);
  border-color: var(--gm-male, #3f5c6e);
}
.ft-select-check.is-checked::after {
  content: "";
  display: block;
  margin: 3px auto 0;
  width: 5px;
  height: 9px;
  border: 2px solid #fff;
  border-top: none;
  border-left: none;
  transform: rotate(45deg);
}

/* ── 头像 ── */
.ft-avatar {
  width: var(--ft-avatar-size);
  height: var(--ft-avatar-size);
  border-radius: 50%;
  background: var(--avatar-fill);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
  border: 1px solid rgba(90, 80, 60, 0.12);
  transition:
    width var(--ft-card-dur) var(--ft-card-ease),
    height var(--ft-card-dur) var(--ft-card-ease);
}
.ft-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ft-avatar-text {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: var(--ft-avatar-glyph);
  font-weight: 700;
  color: var(--card-accent, var(--card-stroke));
  line-height: 1;
  transition: font-size var(--ft-card-dur) var(--ft-card-ease);
}

/* ── 名字 ── */
.ft-card-name {
  margin-top: 8px;
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: var(--ft-name-size);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--name-fill);
  text-align: center;
  max-width: calc(var(--card-w, 88px) - 12px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: font-size var(--ft-card-dur) var(--ft-card-ease);
}
.ft-card-kinship {
  margin-top: 2px;
  font-family: "Noto Sans SC", "PingFang SC", sans-serif;
  font-size: 10px;
  font-weight: 400;
  color: var(--gm-text-muted, #7a756c);
  opacity: 0.9;
  text-align: center;
  max-width: calc(var(--card-w, 88px) - 12px);
  line-height: 1.3;
  animation: ft-kinship-in 0.34s var(--ft-card-ease);
}
.ft-kinship-tags {
  margin-top: 1px;
  font-size: 9px;
  line-height: 1.2;
  opacity: 0.8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ft-tag + .ft-tag::before {
  content: "·";
  margin: 0 1px;
}
.ft-card-kinship--unknown {
  opacity: 0.45;
  cursor: help;
  font-size: 12px;
  user-select: none;
}

/* ── 称呼加载中：三点跳动 ── */
.ft-card-kinship--loading {
  display: flex;
  gap: 4px;
  align-items: center;
  justify-content: center;
  margin-top: 5px;
  height: 13px;
}
.ft-kinship-dot {
  display: inline-block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--name-fill);
  opacity: 0.25;
  animation: ft-dot-pulse 1.2s ease-in-out infinite;
}
.ft-kinship-dot:nth-child(2) {
  animation-delay: 0.2s;
}
.ft-kinship-dot:nth-child(3) {
  animation-delay: 0.4s;
}
@keyframes ft-dot-pulse {
  0%,
  80%,
  100% {
    opacity: 0.2;
    transform: scale(0.8);
  }
  40% {
    opacity: 0.8;
    transform: scale(1.2);
  }
}

/* ── 称呼路径 tooltip ── */
.ft-card[data-tooltip] {
  overflow: visible;
}
.ft-card[data-tooltip]:hover::after {
  content: attr(data-tooltip);
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  background: rgba(58, 56, 50, 0.9);
  color: #f3eee4;
  font-size: 11px;
  line-height: 1.4;
  padding: 4px 8px;
  border-radius: 4px;
  pointer-events: none;
  z-index: 9999;
  box-shadow: var(--gm-shadow-sm);
}
/* 性别色条占用 ::before，tooltip 箭头改用 filter 阴影即可，不再画三角 */

/* ── 朱砂「本」印 ── */
.ft-seal {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 16px;
  height: 16px;
  border: 1px solid var(--gm-cinnabar, #a63d32);
  border-radius: 2px;
  color: var(--gm-cinnabar, #a63d32);
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 10px;
  font-weight: 700;
  line-height: 14px;
  text-align: center;
  background: var(--gm-cinnabar-soft, rgba(166, 61, 50, 0.1));
  pointer-events: none;
  z-index: 2;
}

/* ── 角标 ── */
.ft-badge {
  position: absolute;
  font-size: 9px;
  font-weight: 600;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 3px;
  pointer-events: none;
  z-index: 2;
}
.ft-badge-marriage {
  top: 4px;
  right: 4px;
  background: rgba(243, 238, 228, 0.95);
  border: 1px solid #c9b49a;
  color: #7a5230;
}
.ft-badge-partner {
  border-color: #b9ad94;
  color: #6b5d3d;
  border-style: dashed;
}
.ft-card.is-current .ft-badge-marriage {
  top: 22px;
}
.ft-badge-adopted {
  bottom: 4px;
  left: 6px;
  background: rgba(239, 244, 241, 0.95);
  border: 1px solid #9bb5ac;
  color: #3a524c;
}
/* 「本」印在右上角；本人同时已故时，「故」紧挨在「本」印左侧，与之同排 */
.ft-card.is-current .ft-badge-deceased {
  top: 4px;
  bottom: auto;
  right: 23px;
  height: 16px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
}
.ft-badge-deceased {
  bottom: 4px;
  right: 4px;
  background: rgba(235, 230, 220, 0.95);
  border: 1px solid #b0aaa0;
  color: #6a6560;
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 10px;
  padding: 2px 4px;
  pointer-events: auto;
  cursor: default;
}

/* ── 路径节点高亮（赭石） ── */
.ft-card.is-path-node {
  box-shadow:
    0 0 0 2px var(--gm-path, #9a6b3f),
    0 3px 12px var(--gm-path-soft, rgba(154, 107, 63, 0.2));
  border-color: var(--gm-path, #9a6b3f);
}

@keyframes ft-kinship-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ft-card {
    transition:
      box-shadow 0.15s,
      border-color 0.15s;
  }
  .ft-avatar,
  .ft-avatar-text,
  .ft-card-name {
    transition: none;
  }
  .ft-card-kinship {
    animation: none;
  }
}
</style>
