<template>
  <div
    ref="cardRef"
    class="ft-card"
    :data-stroke-neutral="card.strokeNeutral || undefined"
    :class="[
      card.gender,
      `card-style-${cardStyle}`,
      {
        'is-current': card.isCurrent,
        'is-selected': selectMode && selected,
        'is-path-node': isPathNode,
        'has-kinship': showKinship,
        'is-landscape': orientation === 'landscape',
        'is-name-compact': nameCompact,
        'is-tilting': tilting,
        'is-preview': Boolean(previewState),
        'is-preview-added': previewState === 'added',
        'is-preview-changed': previewState === 'changed',
        'is-preview-removed': previewState === 'removed',
      },
    ]"
    :style="cardColorVars"
    @click.stop="onClick"
    @contextmenu.prevent="emit('contextmenu', $event, card)"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerLeave"
    @pointerleave="onPointerLeave"
    @mousemove="onMouseMoveTilt"
    @mouseenter="onMouseEnter"
    @mouseleave="onMouseLeave"
  >
    <!-- 倾斜做在内层，外层保持静止命中盒，避免 transform 反馈污染坐标 -->
    <div class="ft-card-face" :style="tiltStyle">
      <div
        v-if="selectMode"
        class="ft-select-check"
        :class="{ 'is-checked': selected }"
        @click.stop="emit('toggle-select', card.id)"
      />
      <!-- 谱系水印：中文姓氏首字 / 英文首字母，钉在右下角，不随称谓移动 -->
      <div
        v-if="nameWatermark"
        class="ft-name-mark"
        :class="nameScript === 'en' ? 'is-en' : 'is-zh'"
        aria-hidden="true"
      >
        <span class="ft-name-mark-text">{{ nameWatermark }}</span>
      </div>
      <div class="ft-avatar">
        <img v-if="card.avatar" :src="card.avatar" class="ft-avatar-img" :alt="card.name" />
        <span v-else class="ft-avatar-text">{{ displayName?.charAt(0) }}</span>
      </div>
      <div class="ft-card-body">
        <div
          ref="nameRef"
          class="ft-card-name"
          :class="nameScript === 'en' ? 'is-en' : 'is-zh'"
        >{{ displayName }}</div>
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
      </div>
      <!-- 角标：精简模式隐藏婚次，保留本人印 / 领 / 故 -->
      <div v-if="card.isCurrent" class="ft-seal" title="本人">本</div>
      <div
        v-if="card.spouseBadge && chrome !== 'minimal'"
        class="ft-badge ft-badge-marriage"
        :class="{ 'ft-badge-partner': card.isPartner }"
      >{{ card.spouseBadge }}</div>
      <div
        v-if="card.isDeceased"
        class="ft-badge ft-badge-deceased"
        :title="card.deathDate || card.deathDateLunar ? '卒：' + formatDateWithLunar(card.deathDate, { lunarText: card.deathDateLunar }) : '已故'"
      >故</div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { CardStyle } from "../config/viewSchemes";
import { formatDateWithLunar } from "../utils/lunarDate";
import { detectNameScript, toEnglishDisplayName, toNameWatermarkGlyph } from "../utils/nameWatermark";

const props = defineProps({
  card: { type: Object, required: true },
  selectMode: { type: Boolean, default: false },
  selected: { type: Boolean, default: false },
  isPathNode: { type: Boolean, default: false },
  kinshipEntry: { type: Object, default: null },
  isKinshipLoading: { type: Boolean, default: false },
  chrome: { type: String, default: "full" },
  cardStyle: { type: String, default: CardStyle.PORTRAIT },
  /** 是否展示敏感标签（非婚生）；分享页、导出默认不展示 */
  showSensitiveTags: { type: Boolean, default: false },
  /** portrait：竖卡；landscape：横卡（横向树 / 横名条） */
  orientation: { type: String, default: "portrait" },
  /** 提交包预览标记：null | 'added' | 'changed' | 'removed'（§8.3.1） */
  previewState: { type: String, default: null },
});
const emit = defineEmits(["click", "contextmenu", "hover", "hover-end", "toggle-select"]);

const cardRef = ref(null);
const nameRef = ref(null);
const nameCompact = ref(false);
const tilting = ref(false);
const tiltTransform = ref("");
let nameFitBusy = false;
let nameResizeObs = null;

/**
 * Yuemiu 鼠标跟随倾斜：https://yuemiu.net/components/3d-card-tilt/
 * 画布 .ft-viewport 使用 CSS zoom。Chrome 128+ 的 getBoundingClientRect 已含 CSS zoom
 *（与 clientX/Y 同属视觉坐标）；旧内核仍可能返回未缩放盒，需按 zoom 映射。
 * 倾斜做在内层 face，外层命中盒不变形。
 */
const TILT_STRENGTH = 16;
const TILT_PERSPECTIVE = 1100;

const reduceMotion =
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

const cardColorVars = computed(() => ({
  "--card-fill": props.card.fill,
  "--card-stroke": props.card.stroke,
  "--card-accent": props.card.accent,
  "--avatar-fill": props.card.avatarFill,
  "--name-fill": props.card.nameFill,
}));

const tiltStyle = computed(() =>
  reduceMotion || !tilting.value ? undefined : { transform: tiltTransform.value },
);

function viewportZoomOf(el) {
  const vp = el?.closest?.(".ft-viewport");
  if (!vp) return 1;
  const z = parseFloat(getComputedStyle(vp).zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

function clamp01(n) {
  return Math.min(1, Math.max(0, n));
}

/** 将 getBoundingClientRect 映射为与 clientX/Y 一致的视觉命中盒 */
function cardHitBox(el) {
  const zoom = viewportZoomOf(el);
  const r = el.getBoundingClientRect();
  if (zoom === 1) {
    return { left: r.left, top: r.top, width: r.width, height: r.height, zoom };
  }
  // offsetWidth 一般是布局宽（不含 CSS zoom）；GBR 在现代浏览器已是视觉宽。
  // ratio ≈ zoom → 直接用；ratio ≈ 1 → 旧内核未缩放，再按 wrap 原点映射。
  const layoutW = el.offsetWidth;
  if (layoutW > 0) {
    const ratio = r.width / layoutW;
    if (Math.abs(ratio - zoom) <= Math.abs(ratio - 1)) {
      return { left: r.left, top: r.top, width: r.width, height: r.height, zoom };
    }
  }
  const wrap = el.closest(".ft-wrap");
  const wr = wrap?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return {
    left: wr.left + (r.left - wr.left) * zoom,
    top: wr.top + (r.top - wr.top) * zoom,
    width: r.width * zoom,
    height: r.height * zoom,
    zoom,
  };
}

/** 称谓标签（同父异母 / 二婚 …）；敏感标签按开关过滤 */
const visibleTags = computed(() =>
  (props.kinshipEntry?.tags ?? []).filter((t) => !t.sensitive || props.showSensitiveTags),
);

/** 主名文字体系，以及右下角水印用字 */
const nameScript = computed(() => detectNameScript(props.card.name));
const displayName = computed(() =>
  nameScript.value === "en" ? toEnglishDisplayName(props.card.name) : String(props.card.name || "").trim(),
);
const nameWatermark = computed(() => toNameWatermarkGlyph(props.card.name));

function nameOverflows(el) {
  return el.scrollWidth > el.clientWidth + 0.5;
}

/** 放不下时只缩小一档字号，仍超出再走省略号 */
async function fitCardName() {
  const el = nameRef.value;
  if (!el || nameFitBusy) return;
  nameFitBusy = true;
  try {
    nameCompact.value = false;
    await nextTick();
    const current = nameRef.value;
    if (current && nameOverflows(current)) nameCompact.value = true;
  } finally {
    nameFitBusy = false;
  }
}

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

function resetTilt() {
  tilting.value = false;
  tiltTransform.value = "";
}

/** Yuemiu mouse-follow tilt：https://yuemiu.net/components/3d-card-tilt/ */
function onMouseMoveTilt(e) {
  const el = cardRef.value;
  if (reduceMotion || !el) return;
  // 拖动视口时鼠标必然扫过卡片：此时既不做倾斜，也不读布局。
  // cardHitBox 里的 getBoundingClientRect / getComputedStyle 会在每一帧强制回流，
  // 平移本身又每帧改 transform，两者叠在一起就是「拖起来发黏」的主因。
  if (el.closest?.(".ft-wrap.is-panning")) {
    if (tilting.value) resetTilt();
    return;
  }
  const box = cardHitBox(el);
  if (!box.width || !box.height) return;

  const x = clamp01((e.clientX - box.left) / box.width);
  const y = clamp01((e.clientY - box.top) / box.height);
  const perspective = Math.round(TILT_PERSPECTIVE / box.zoom);
  const rx = (0.5 - y) * TILT_STRENGTH;
  const ry = (x - 0.5) * TILT_STRENGTH;
  tilting.value = true;
  tiltTransform.value = `perspective(${perspective}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
}

function onMouseEnter() {
  emit("hover", props.card.id);
}

function onMouseLeave() {
  resetTilt();
  emit("hover-end");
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

function onPointerLeave() {
  clearPress();
  // 触控离开时也复位；鼠标由 mouseleave 处理倾斜
  if (!tilting.value) return;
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
  if (entry?.formSummary && entry.formSummary !== "无") return entry.formSummary;
  // 走到这里说明关系算得出来、但显示称谓为空（常见于排行或长幼无从判断）。
  return "暂无叫法";
}

onMounted(() => {
  fitCardName();
  document.fonts?.ready?.then(() => fitCardName());
  if (typeof ResizeObserver !== "undefined" && cardRef.value) {
    nameResizeObs = new ResizeObserver(() => fitCardName());
    nameResizeObs.observe(cardRef.value);
  }
});

watch(
  () => [displayName.value, props.orientation, showKinship.value, props.cardStyle],
  () => fitCardName(),
);

onBeforeUnmount(() => {
  nameResizeObs?.disconnect();
  nameResizeObs = null;
  clearPress();
  resetTilt();
});
</script>

<style scoped>
/* ── 成员卡片（宣纸底 + 左侧性别色条） ── */
.ft-card {
  position: relative;
  width: var(--card-w, 88px);
  height: var(--card-h, 120px);
  box-sizing: border-box;
  /* 随疏密方案缩放；无称谓更大头像+名字，有称谓略缩以腾位 */
  --ft-s: var(--ft-content-scale, 1);
  --ft-avatar-size: calc(58px * var(--ft-s));
  --ft-name-size: calc(15px * var(--ft-s));
  --ft-avatar-glyph: calc(21px * var(--ft-s));
  --ft-name-mt: calc(7px * var(--ft-s));
  --ft-kinship-size: calc(10px * var(--ft-s));
  --ft-tag-size: calc(9px * var(--ft-s));
  --ft-badge-size: calc(9px * var(--ft-s));
  --ft-seal-size: calc(16px * var(--ft-s));
  --ft-seal-font: calc(10px * var(--ft-s));
  --ft-body-h: calc(88px * var(--ft-s)); /* avatar + name mt + name */
  --ft-card-ease: cubic-bezier(0.22, 1, 0.36, 1);
  --ft-card-dur: 0.36s;
  cursor: pointer;
  overflow: visible;
}
.ft-card.is-tilting {
  z-index: 6;
}
.ft-card-face {
  position: absolute;
  inset: 0;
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
  padding-top: max(
    calc(10px * var(--ft-s)),
    calc((var(--card-h, 120px) - 2px - var(--ft-body-h)) / 2)
  );
  box-shadow: var(--gm-shadow-sm, 0 1px 6px rgba(50, 42, 30, 0.07));
  /* 透视只放在 transform 里，避免与父级 perspective 叠加重心发飘 */
  transform-origin: 50% 50%;
  transition:
    box-shadow 0.15s,
    border-color 0.15s,
    padding-top var(--ft-card-dur) var(--ft-card-ease),
    transform 0.12s ease-out;
}
.ft-card.is-tilting .ft-card-face {
  transform-style: preserve-3d;
  will-change: transform;
}
.ft-card.has-kinship {
  --ft-avatar-size: calc(50px * var(--ft-s));
  --ft-name-size: calc(13px * var(--ft-s));
  --ft-avatar-glyph: calc(18px * var(--ft-s));
  --ft-name-mt: calc(5px * var(--ft-s));
  --ft-body-h: calc(74px * var(--ft-s));
}
.ft-card.has-kinship .ft-card-face {
  padding-top: calc(10px * var(--ft-s));
}

/* ── 提交包预览（§8.3.1）：非正式样式，不参与导出 / 正式观感 ──
   一律虚线边框 + 降饱和；待删除再加删除态（对角划 + 更淡）。
   颜色取 --gm-preview*，缺省时退化为中性灰蓝，避免与「新增绿 / 删除红」抢语义。 */
.ft-card.is-preview .ft-card-face {
  border-style: dashed;
  border-color: var(--gm-preview, #6f8f78);
  border-left-color: var(--gm-preview, #6f8f78);
  border-left-style: dashed;
  box-shadow: none;
  background-image: linear-gradient(
    rgba(255, 255, 255, 0.35),
    rgba(255, 255, 255, 0.35)
  );
}
.ft-card.is-preview .ft-avatar,
.ft-card.is-preview .ft-card-name,
.ft-card.is-preview .ft-card-kinship {
  opacity: 0.78;
}
.ft-card.is-preview-changed .ft-card-face {
  border-color: var(--gm-preview-changed, #5a7285);
  border-left-color: var(--gm-preview-changed, #5a7285);
}
.ft-card.is-preview-removed .ft-card-face {
  border-color: var(--gm-preview-removed, #a97070);
  border-left-color: var(--gm-preview-removed, #a97070);
  opacity: 0.55;
  background-image: repeating-linear-gradient(
    -45deg,
    rgba(169, 112, 112, 0.14) 0,
    rgba(169, 112, 112, 0.14) 2px,
    transparent 2px,
    transparent 7px
  );
}
.ft-card.is-preview-removed .ft-card-name {
  text-decoration: line-through;
  text-decoration-color: var(--gm-preview-removed, #a97070);
}
/* 预览角标：只标识状态，不抢卡片主体 */
.ft-card.is-preview .ft-card-face::after {
  content: "预览";
  position: absolute;
  top: calc(2px * var(--ft-s, 1));
  right: calc(4px * var(--ft-s, 1));
  font-size: calc(8px * var(--ft-s, 1));
  line-height: 1.4;
  letter-spacing: 0.08em;
  color: var(--gm-preview, #6f8f78);
  pointer-events: none;
}
.ft-card.is-preview-changed .ft-card-face::after {
  color: var(--gm-preview-changed, #5a7285);
}
.ft-card.is-preview-removed .ft-card-face::after {
  content: "将删除";
  color: var(--gm-preview-removed, #a97070);
}
.ft-card.is-preview:hover .ft-card-face {
  box-shadow: none;
}

/* 竖卡正文区：保持原有纵向排版 */
.ft-card-body {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 0;
  width: 100%;
}

/* 竖卡有称谓时：名字贴上头像，称谓+标签在剩余高度内垂直居中 */
.ft-card.has-kinship:not(.is-landscape) .ft-card-body {
  flex: 1;
  min-height: 0;
}
.ft-card.has-kinship:not(.is-landscape) .ft-card-kinship {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin-top: 0;
  min-height: 0;
}

/* ── 横卡（横向树）：头像左、文字右，徽章另套定位 ── */
.ft-card.is-landscape {
  --ft-avatar-size: calc(46px * var(--ft-s));
  --ft-name-size: calc(14px * var(--ft-s));
  --ft-avatar-glyph: calc(17px * var(--ft-s));
  --ft-kinship-size: calc(10px * var(--ft-s));
  --ft-name-mt: 0px;
  --ft-body-h: auto;
}
.ft-card.is-landscape .ft-card-face {
  flex-direction: row;
  align-items: center;
  justify-content: flex-start;
  gap: calc(10px * var(--ft-s));
  padding-top: 0;
  padding-left: calc(8px * var(--ft-s));
  padding-right: calc(28px * var(--ft-s));
}
.ft-card.is-landscape.has-kinship {
  --ft-avatar-size: calc(44px * var(--ft-s));
  --ft-name-size: calc(13px * var(--ft-s));
  --ft-avatar-glyph: calc(16px * var(--ft-s));
}
.ft-card.is-landscape.has-kinship .ft-card-face {
  padding-top: 0;
}
.ft-card.is-landscape .ft-card-body {
  flex: 1;
  align-items: flex-start;
  justify-content: center;
  gap: calc(2px * var(--ft-s));
  padding-right: calc(2px * var(--ft-s));
}
.ft-card.is-landscape .ft-card-name {
  margin-top: 0;
  text-align: left;
  width: 100%;
  max-width: 100%;
}
.ft-card.is-landscape .ft-card-kinship {
  margin-top: 0;
  text-align: left;
  max-width: 100%;
}
.ft-card.is-landscape .ft-kinship-tags {
  white-space: nowrap;
}
/* 横卡徽章：婚次右上；本/故右下竖排感 */
.ft-card.is-landscape .ft-badge-marriage {
  top: calc(4px * var(--ft-s));
  right: calc(4px * var(--ft-s));
}
.ft-card.is-landscape .ft-seal {
  top: 50%;
  bottom: auto;
  right: calc(4px * var(--ft-s));
  transform: translateY(-50%);
}
.ft-card.is-landscape .ft-badge-deceased {
  top: auto;
  bottom: calc(4px * var(--ft-s));
  right: calc(4px * var(--ft-s));
}
/* 本人横卡：「本」印右上，「故」右下，婚次给印让位 */
.ft-card.is-landscape.is-current .ft-seal {
  top: calc(4px * var(--ft-s));
  bottom: auto;
  transform: none;
}
.ft-card.is-landscape.is-current .ft-badge-marriage {
  right: calc(8px * var(--ft-s) + var(--ft-seal-size, 16px));
}
.ft-card.is-landscape.is-current .ft-badge-deceased {
  right: calc(4px * var(--ft-s));
  bottom: calc(4px * var(--ft-s));
  height: auto;
}
.ft-card:hover .ft-card-face {
  box-shadow: var(--gm-shadow-md, 0 3px 14px rgba(50, 42, 30, 0.11));
}
.ft-card.is-current {
  --ft-glow-angle: 0deg;
  z-index: 3;
}
.ft-card.is-current .ft-card-face {
  border-color: var(--gm-cinnabar, #a63d32);
  border-left-color: var(--gm-cinnabar, #a63d32);
  border-left-width: 3px;
  box-shadow:
    0 0 0 1px rgba(166, 61, 50, 0.35),
    0 0 10px rgba(166, 61, 50, 0.22);
  animation: ft-current-halo 2.4s ease-in-out infinite;
}
/* 只在边框上跑一圈高光，不铺到卡片正面。
   注意：-webkit-mask-composite / mask-composite 不被海报导出库（html2canvas）
   支持，导出时环会被铺满整卡。导出走 posterExportService 的中性卡片渲染，
   本人卡（含此环、本人印、称谓）本就不进海报，故此处维持屏幕特效。 */
.ft-card.is-current .ft-card-face::before {
  content: "";
  position: absolute;
  inset: -3px;
  border-radius: 11px;
  padding: 2.5px;
  box-sizing: border-box;
  background: conic-gradient(
    from var(--ft-glow-angle),
    rgba(166, 61, 50, 0.15) 0deg,
    rgba(166, 61, 50, 0.15) 280deg,
    rgba(212, 140, 90, 1) 310deg,
    rgba(255, 220, 180, 0.95) 325deg,
    rgba(212, 140, 90, 1) 340deg,
    rgba(166, 61, 50, 0.15) 360deg
  );
  -webkit-mask:
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  pointer-events: none;
  z-index: 4;
  animation: ft-current-spin 2.2s linear infinite;
}
.ft-card.is-selected .ft-card-face {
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

/* ── 谱系水印：右下角单字/首字母，跟随侧边条色，低透明裁切 ── */
.ft-name-mark {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  z-index: 0;
  border-radius: 7px;
}
.ft-name-mark-text {
  position: absolute;
  right: -0.14em;
  bottom: -0.2em;
  font-family: "Huiwen Mincho", "Songti SC", "Noto Serif SC", serif;
  font-size: calc(54px * var(--ft-s, 1));
  font-weight: 400;
  line-height: 1;
  color: var(--card-accent, var(--gm-male-accent, #4a6a7c));
  opacity: 0.08;
}
.ft-name-mark.is-en .ft-name-mark-text {
  font-family: "Cinzel", "Times New Roman", serif;
  font-size: calc(50px * var(--ft-s, 1));
  right: -0.08em;
  bottom: -0.16em;
}
.ft-card.is-landscape .ft-name-mark-text {
  font-size: calc(34px * var(--ft-s, 1));
  right: -0.2em;
  bottom: -0.28em;
}
.ft-card.is-landscape .ft-name-mark.is-en .ft-name-mark-text {
  font-size: calc(32px * var(--ft-s, 1));
}
.ft-card.is-preview .ft-name-mark {
  opacity: 0.7;
}

/* ── 头像 ── */
.ft-avatar {
  position: relative;
  z-index: 1;
  width: var(--ft-avatar-size);
  height: var(--ft-avatar-size);
  border-radius: 50%;
  background: var(--avatar-fill);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: visible;
  isolation: isolate; /* 避免 ::before 落到卡片底色之下 */
  flex-shrink: 0;
  border: 1px solid rgba(90, 80, 60, 0.12);
  transition:
    width var(--ft-card-dur) var(--ft-card-ease),
    height var(--ft-card-dur) var(--ft-card-ease);
}
/* 头像外围径向柔光（性别色）；本人改朱砂 */
.ft-avatar::before {
  content: "";
  position: absolute;
  inset: -16px;
  border-radius: 50%;
  z-index: -1;
  pointer-events: none;
  /* 终点必须写「同色零透明」而不是 transparent：transparent = rgba(0,0,0,0)，
     导出（html2canvas 走 canvas 渐变）会把色相一起褪向黑色，发灰发深。 */
  background: radial-gradient(
    circle closest-side,
    rgba(74, 106, 124, 0.36) 0%,
    rgba(74, 106, 124, 0) 100%
  );
}
.ft-card.female .ft-avatar::before {
  background: radial-gradient(
    circle closest-side,
    rgba(154, 90, 98, 0.36) 0%,
    rgba(154, 90, 98, 0) 100%
  );
}
.ft-card.is-current .ft-avatar::before {
  background: radial-gradient(
    circle closest-side,
    rgba(166, 61, 50, 0.34) 0%,
    rgba(166, 61, 50, 0) 100%
  );
}
.ft-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 50%;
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
  margin-top: var(--ft-name-mt, 8px);
  font-family: "Huiwen Mincho", "Noto Serif SC", "Songti SC", serif;
  font-size: var(--ft-name-size);
  font-weight: 500;
  letter-spacing: 0.1em;
  text-indent: 0.1em;
  color: var(--name-fill);
  text-align: center;
  max-width: calc(var(--card-w, 88px) - 12px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: font-size var(--ft-card-dur) var(--ft-card-ease);
}
.ft-card-name.is-en {
  font-family: "Cormorant Garamond", "Times New Roman", Georgia, serif;
  letter-spacing: 0.04em;
  text-indent: 0;
}
.ft-card.is-landscape .ft-card-name.is-zh {
  text-indent: 0;
}
.ft-card.is-landscape .ft-card-name.is-en {
  letter-spacing: 0.02em;
}
/* 姓名只允许缩小一档，避免无限缩小 */
.ft-card.is-name-compact {
  --ft-name-size: calc(13px * var(--ft-s));
}
.ft-card.has-kinship.is-name-compact {
  --ft-name-size: calc(11px * var(--ft-s));
}
.ft-card.is-landscape.is-name-compact {
  --ft-name-size: calc(12px * var(--ft-s));
}
.ft-card.is-landscape.has-kinship.is-name-compact {
  --ft-name-size: calc(11px * var(--ft-s));
}
.ft-card-kinship {
  margin-top: calc(2px * var(--ft-s, 1));
  font-family: "Noto Sans SC", "PingFang SC", sans-serif;
  font-size: var(--ft-kinship-size, 10px);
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
  font-size: var(--ft-tag-size, 9px);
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
  font-size: calc(12px * var(--ft-s, 1));
  user-select: none;
}

/* ── 称呼加载中：三点跳动 ── */
.ft-card-kinship--loading {
  display: flex;
  gap: calc(4px * var(--ft-s, 1));
  align-items: center;
  justify-content: center;
  margin-top: calc(5px * var(--ft-s, 1));
  height: calc(13px * var(--ft-s, 1));
}
.ft-kinship-dot {
  display: inline-block;
  width: calc(5px * var(--ft-s, 1));
  height: calc(5px * var(--ft-s, 1));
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

/* ── 朱砂「本」印（右下角；与「故」同排，本人又已故时「故」在其左侧） ── */
.ft-seal {
  position: absolute;
  bottom: calc(4px * var(--ft-s, 1));
  right: calc(4px * var(--ft-s, 1));
  width: var(--ft-seal-size, 16px);
  height: var(--ft-seal-size, 16px);
  border: 1px solid var(--gm-cinnabar, #a63d32);
  border-radius: 2px;
  color: var(--gm-cinnabar, #a63d32);
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: var(--ft-seal-font, 10px);
  font-weight: 700;
  line-height: calc(var(--ft-seal-size, 16px) - 2px);
  text-align: center;
  background: var(--gm-cinnabar-soft, rgba(166, 61, 50, 0.1));
  pointer-events: none;
  z-index: 2;
}

/* ── 角标 ── */
.ft-badge {
  position: absolute;
  font-size: var(--ft-badge-size, 9px);
  font-weight: 600;
  line-height: 1;
  padding: calc(2px * var(--ft-s, 1)) calc(5px * var(--ft-s, 1));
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
}
.ft-card.is-current .ft-badge-deceased {
  right: calc(7px + var(--ft-seal-size, 16px));
  height: var(--ft-seal-size, 16px);
  box-sizing: border-box;
  display: flex;
  align-items: center;
}
.ft-badge-deceased {
  bottom: calc(4px * var(--ft-s, 1));
  right: calc(4px * var(--ft-s, 1));
  background: #ebe6dc;
  border: 1px solid #b0aaa0;
  color: #6a6560;
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: var(--ft-seal-font, 10px);
  padding: calc(2px * var(--ft-s, 1)) calc(4px * var(--ft-s, 1));
  pointer-events: auto;
  cursor: default;
}


/* ── 路径节点高亮（赭石） ── */
.ft-card.is-path-node .ft-card-face {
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

@keyframes ft-current-spin {
  to {
    --ft-glow-angle: 360deg;
  }
}

@keyframes ft-current-halo {
  0%,
  100% {
    box-shadow:
      0 0 0 1px rgba(166, 61, 50, 0.3),
      0 0 8px rgba(166, 61, 50, 0.18);
  }
  50% {
    box-shadow:
      0 0 0 1px rgba(166, 61, 50, 0.5),
      0 0 14px rgba(166, 61, 50, 0.32);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ft-card {
    will-change: auto;
    transition:
      box-shadow 0.15s,
      border-color 0.15s;
  }
  .ft-card.is-tilting {
    z-index: auto;
  }
  .ft-avatar,
  .ft-avatar-text,
  .ft-card-name {
    transition: none;
  }
  .ft-card-kinship {
    animation: none;
  }
  .ft-card.is-current .ft-card-face {
    animation: none;
    box-shadow:
      0 0 0 2px rgba(166, 61, 50, 0.5),
      0 0 12px rgba(166, 61, 50, 0.28);
  }
  .ft-card.is-current .ft-card-face::before {
    animation: none;
    background: rgba(166, 61, 50, 0.7);
  }
}
</style>

<style>
@font-face {
  font-family: "Huiwen Mincho";
  src: url("/fonts/huiwen-mincho.woff2") format("woff2");
  font-display: swap;
}
@font-face {
  font-family: "Cinzel";
  src: url("/fonts/cinzel.woff2") format("woff2");
  font-weight: 500;
  font-display: swap;
}
@font-face {
  font-family: "Cormorant Garamond";
  src: url("/fonts/cormorant-garamond.woff2") format("woff2");
  font-weight: 500;
  font-display: swap;
}
</style>
