<template>
  <div
    ref="containerRef"
    class="ft-wrap"
    :class="`layout-${props.layoutMode}`"
    @wheel.prevent="onWheel"
    @mousedown="onPanStart"
    @mousemove="onPanMove"
    @mouseup="onPanEnd"
    @mouseleave="onPanEnd"
    @click.self="onBgClick"
  >
    <div class="ft-pan" :style="panStyle">
      <div ref="viewportRef" class="ft-viewport" :style="zoomStyle">
        <!-- ── 连线层 ── -->
        <svg
          class="ft-svg"
          :width="canvas.w"
          :height="canvas.h"
          :viewBox="`0 0 ${canvas.w} ${canvas.h}`"
        >
          <defs>
            <marker
              id="arr"
              markerWidth="10"
              markerHeight="8"
              refX="7"
              refY="4"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <circle cx="4" cy="4" r="3" fill="#7096b5" />
            </marker>
            <marker
              id="arr-adopted"
              markerWidth="10"
              markerHeight="8"
              refX="7"
              refY="4"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <circle cx="4" cy="4" r="3" fill="#5a8f82" />
            </marker>
            <marker
              id="arr-hl"
              markerWidth="10"
              markerHeight="8"
              refX="7"
              refY="4"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <circle cx="4" cy="4" r="3" fill="#f97316" />
            </marker>
          </defs>
          <path
            v-for="e in svgEdges"
            :key="e.id"
            :d="e.d"
            :stroke="e.isHighlighted ? '#f97316' : e.stroke"
            :stroke-width="e.isHighlighted ? 2.5 : e.width"
            :stroke-dasharray="e.isHighlighted ? 'none' : e.dash || 'none'"
            :marker-end="
              e.arrow
                ? `url(#${e.isHighlighted ? 'arr-hl' : e.markerId || 'arr'})`
                : 'none'
            "
            :style="{ opacity: hoveredPathInfo && !e.isHighlighted ? 0.25 : 1 }"
            fill="none"
          />
        </svg>

        <!-- ── 家庭单元 ── -->
        <div
          v-for="u in layoutUnits"
          :key="u.id"
          class="ft-unit"
          :style="{
            left: u.x + 'px',
            top: u.y + 'px',
            width: u.w + 'px',
            height: u.h + 'px',
          }"
        >
          <!-- 父母来源芯片（左上角） -->
          <div v-if="u.parentChips?.length" class="ft-parent-chips">
            <div
              v-for="chip in u.parentChips"
              :key="chip.id"
              class="ft-parent-chip"
              :class="
                chip.gender === 'female'
                  ? 'ft-parent-chip--female'
                  : 'ft-parent-chip--male'
              "
            >
              <div class="ft-chip-av">
                <img
                  v-if="chip.avatar"
                  :src="chip.avatar"
                  class="ft-chip-img"
                />
                <span v-else class="ft-chip-initials">{{
                  chip.name?.charAt(0)
                }}</span>
              </div>
              <span class="ft-chip-name">{{ chip.name }}</span>
            </div>
          </div>
          <!-- 成员卡片 -->
          <div
            v-for="card in u.cards"
            :key="card.id"
            class="ft-card"
            :class="[
              card.gender,
              {
                'is-current': card.isCurrent,
                'is-deceased': card.isDeceased,
                'is-selected': selectMode && selectedIds.has(card.id),
                'is-path-node':
                  hoveredPathInfo &&
                  hoveredPathInfo.pathMemberIds.has(card.id) &&
                  !card.isCurrent,
              },
            ]"
            :style="{
              '--card-fill': card.fill,
              '--card-stroke': card.stroke,
              '--avatar-fill': card.avatarFill,
              '--name-fill': card.nameFill,
            }"
            @click.stop="onCardClick(card)"
            @contextmenu.prevent="onCardCtx($event, card)"
            @mouseenter="onCardHover(card.id)"
            @mouseleave="onCardHoverEnd()"
          >
            <div
              v-if="selectMode"
              class="ft-select-check"
              :class="{ 'is-checked': selectedIds.has(card.id) }"
              @click.stop="emit('toggle-select', card.id)"
            />
            <div class="ft-avatar">
              <img
                v-if="card.avatar"
                :src="card.avatar"
                class="ft-avatar-img"
                :alt="card.name"
              />
              <span v-else class="ft-avatar-text">{{
                card.name?.charAt(0)
              }}</span>
            </div>
            <div class="ft-card-name">{{ card.name }}</div>
            <div
              v-if="card.isCurrent || kinshipTitles.get(card.id)?.title"
              class="ft-card-kinship"
            >
              <template v-if="card.isCurrent">本人</template>
              <template v-else>
                <div
                  v-for="(t, i) in (
                    kinshipTitles.get(card.id)?.title ?? ''
                  ).split(' / ')"
                  :key="i"
                >
                  {{ t }}
                </div>
              </template>
            </div>
            <div
              v-else-if="
                isKinshipLoading &&
                !card.isCurrent &&
                kinshipTitles.get(card.id) == null
              "
              class="ft-card-kinship ft-card-kinship--loading"
            >
              <span class="ft-kinship-dot" /><span
                class="ft-kinship-dot"
              /><span class="ft-kinship-dot" />
            </div>
            <!-- 角标 -->
            <div v-if="card.spouseBadge" class="ft-badge ft-badge-marriage">
              {{ card.spouseBadge }}
            </div>
            <div v-if="card.isAdopted" class="ft-badge ft-badge-adopted">
              领
            </div>
            <div
              v-if="card.isDeceased"
              class="ft-badge ft-badge-deceased"
              :title="card.deathDate ? '卒：' + card.deathDate : undefined"
            >
              💀
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ── 右键菜单 ── -->
    <Teleport to="body">
      <div
        v-if="ctx.visible"
        class="ft-ctx"
        :style="{ left: ctx.x + 'px', top: ctx.y + 'px' }"
      >
        <div class="ft-ctx-item" @click="doEdit">编辑信息</div>
        <div
          v-if="ctx.member?.isSpouseMember"
          class="ft-ctx-item"
          @click="doSpouseMember"
        >
          子女归属
        </div>
        <div v-else class="ft-ctx-item" @click="doQuickAdd">快速添加</div>
        <div class="ft-ctx-sep" />
        <div class="ft-ctx-item danger" @click="doDelete">删除成员</div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from "vue";
import { useKinshipTitles } from "../composables/useKinshipTitles";
import { DEFAULT_EDGE_STYLE } from "../config/edgeStyles";
import { DEFAULT_LAYOUT_MODE } from "../config/layoutModes";
import { buildFamilyLayout } from "../diagram";
import { buildFamilyEdges, findHighlightedPath } from "../diagram/edges";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  常量
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const CARD_W = 88;
const CARD_H = 120;
const PAD_X = 10;      // 单元左右内边距
const PAD_Y = 10;      // 单元上下内边距
const H_GAP = 50;      // 同层单元水平间距
const V_GAP = 90;      // 层间垂直间距
const SPOUSE_GAP = 3;  // 夫妻卡片横向间距
const UNIT_H = CARD_H + PAD_Y * 2;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  Props / Emits
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const props = defineProps({
  members: { type: Array, default: () => [] },
  relationships: { type: Array, default: () => [] },
  currentMember: { type: Object, default: null },
  readonly: { type: Boolean, default: false },
  selectMode: { type: Boolean, default: false },
  selectedIds: { type: Set, default: () => new Set() },
  layoutMode: { type: String, default: DEFAULT_LAYOUT_MODE },
  edgeStyle: { type: String, default: DEFAULT_EDGE_STYLE },
  kinshipMode: { type: String, default: "default" },
});
const emit = defineEmits([
  "member-click",
  "edit-member",
  "manage-relation",
  "delete-member",
  "quick-add",
  "toggle-select",
  "spouse-member-manage",
]);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  视口（pan / zoom）
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const containerRef = ref(null);
const viewportRef = ref(null);
const currentZoom = ref(1);
const pan = reactive({ x: 0, y: 0 });
let panning = false;
let panMoved = false;
let panStart = { mx: 0, my: 0, px: 0, py: 0 };

// pan 在屏幕坐标系中平移；zoom 由独立层处理，保证放大时按目标分辨率重新渲染
const panStyle = computed(() => ({
  transform: `translate(${pan.x}px, ${pan.y}px)`,
}));
const zoomStyle = computed(() => ({ zoom: currentZoom.value }));

function onWheel(e) {
  const delta = e.deltaY < 0 ? 1.1 : 1 / 1.1;
  const next = Math.min(4, Math.max(0.1, currentZoom.value * delta));
  const rect = containerRef.value.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  pan.x = mx - (mx - pan.x) * (next / currentZoom.value);
  pan.y = my - (my - pan.y) * (next / currentZoom.value);
  currentZoom.value = Math.round(next * 100) / 100;
}
function onPanStart(e) {
  if (e.button !== 0) return;
  panning = true;
  panMoved = false;
  panStart = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
}
function onPanMove(e) {
  if (!panning) return;
  const dx = e.clientX - panStart.mx;
  const dy = e.clientY - panStart.my;
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) panMoved = true;
  pan.x = panStart.px + dx;
  pan.y = panStart.py + dy;
}
function onPanEnd() {
  panning = false;
}
function onBgClick() {
  if (!panMoved) emit("member-click", null);
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  称呼计算（异步分块，防止大家谱卡顿）
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const { kinshipTitles, isLoading: isKinshipLoading, recompute: recomputeKinship } =
  useKinshipTitles();

watch(
  [
    () => props.currentMember,
    () => props.members,
    () => props.relationships,
    () => props.kinshipMode,
  ],
  ([member, members, relationships, mode]) => {
    recomputeKinship(member, members, relationships, mode);
  },
  { immediate: true, deep: true },
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  构建家庭单元 + 树结构 + 布局
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const layoutUnits = computed(() =>
  buildFamilyLayout({
    mode: props.layoutMode,
    members: props.members,
    relationships: props.relationships,
    currentMemberId: props.currentMember?.id ?? null,
    options: {
      cardW: CARD_W,
      cardH: CARD_H,
      padX: PAD_X,
      padY: PAD_Y,
      siblingGap: H_GAP,
      generationGap: V_GAP,
      spouseGap: SPOUSE_GAP,
      unitH: UNIT_H,
    },
  }),
);

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  SVG 连线
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const canvas = computed(() => {
  if (!layoutUnits.value.length) return { w: 0, h: 0 };
  let maxX = 0,
    maxY = 0;
  for (const u of layoutUnits.value) {
    maxX = Math.max(maxX, u.x + u.w);
    maxY = Math.max(maxY, u.y + u.h);
  }
  return { w: maxX + 80, h: maxY + 80 };
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  Hover 路径高亮
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const hoveredMemberId = ref(null);
let _hoverTimer = null;

// 当前 hover 路径信息（为 null 表示无可高亮路径）
const hoveredPathInfo = computed(() =>
  findHighlightedPath({
    layoutUnits: layoutUnits.value,
    relationships: props.relationships,
    members: props.members,
    currentMemberId: props.currentMember?.id ?? null,
    hoveredMemberId: hoveredMemberId.value,
  }),
);

function onCardHover(cardId) {
  if (panning || props.selectMode) return;
  clearTimeout(_hoverTimer);
  hoveredMemberId.value = cardId;
}
function onCardHoverEnd() {
  _hoverTimer = setTimeout(() => {
    hoveredMemberId.value = null;
  }, 60);
}

const svgEdges = computed(() => {
  return buildFamilyEdges({
    layoutUnits: layoutUnits.value,
    relationships: props.relationships,
    layoutMode: props.layoutMode,
    edgeStyle: props.edgeStyle,
    highlightedEdgeKeys: hoveredPathInfo.value?.edgeKeys ?? null,
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  右键菜单
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const ctx = reactive({ visible: false, x: 0, y: 0, member: null });
function onCardCtx(e, card) {
  if (props.readonly || props.selectMode) return;
  ctx.member = card.rawMember;
  ctx.x = e.clientX + 4;
  ctx.y = e.clientY + 4;
  ctx.visible = true;
}
function closeCtx() {
  ctx.visible = false;
}
function doEdit() {
  closeCtx();
  emit("edit-member", ctx.member);
}
function doSpouseMember() {
  closeCtx();
  emit("spouse-member-manage", ctx.member);
}
function doQuickAdd() {
  closeCtx();
  emit("quick-add", ctx.member);
}
function doDelete() {
  closeCtx();
  emit("delete-member", ctx.member);
}

function onCardClick(card) {
  closeCtx();
  if (props.selectMode) {
    emit("toggle-select", card.id);
    return;
  }
  emit("member-click", card.rawMember);
}

onMounted(() => document.addEventListener("click", closeCtx, true));
onBeforeUnmount(() => document.removeEventListener("click", closeCtx, true));

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  暴露给父组件
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function zoomIn() {
  currentZoom.value = Math.min(
    4,
    Math.round(currentZoom.value * 1.1 * 100) / 100,
  );
}
function zoomOut() {
  currentZoom.value = Math.max(
    0.1,
    Math.round((currentZoom.value / 1.1) * 100) / 100,
  );
}
function resetView() {
  currentZoom.value = 1;
  pan.x = 0;
  pan.y = 0;
}
function fitView() {
  if (!containerRef.value || !canvas.value?.w) return;
  const { clientWidth: cw, clientHeight: ch } = containerRef.value;
  const scaleX = cw / (canvas.value.w + 160);
  const scaleY = ch / (canvas.value.h + 160);
  const scale = Math.min(scaleX, scaleY, 1);
  currentZoom.value = Math.round(scale * 100) / 100;
  pan.x = (cw - canvas.value.w * scale) / 2;
  pan.y = (ch - canvas.value.h * scale) / 2;
}

function focusMember(memberId) {
  if (!containerRef.value || memberId == null) return;

  let targetCard = null;
  for (const unit of layoutUnits.value) {
    const card = unit.cards.find((c) => c.id === memberId);
    if (card) {
      targetCard = {
        x: unit.x + PAD_X + card.cardIndex * (CARD_W + SPOUSE_GAP) + CARD_W / 2,
        y: unit.y + PAD_Y + CARD_H / 2,
      };
      break;
    }
  }

  if (!targetCard) return;

  const { clientWidth: cw, clientHeight: ch } = containerRef.value;
  const zoom = currentZoom.value;
  pan.x = cw / 2 - targetCard.x * zoom;
  pan.y = ch / 2 - targetCard.y * zoom;
}

function getExportTarget() {
  return {
    el: viewportRef.value,
    width: canvas.value.w,
    height: canvas.value.h,
  };
}

defineExpose({ zoomIn, zoomOut, resetView, fitView, focusMember, currentZoom, getExportTarget });
</script>

<style scoped>
/* ── 容器 ── */
.ft-wrap {
  width: 100%;
  height: 100%;
  overflow: hidden;
  position: relative;
  cursor: grab;
  user-select: none;
}
.ft-wrap:active {
  cursor: grabbing;
}

/* ── 平移层：处理 translate，独立合成层提升性能 ── */
.ft-pan {
  position: absolute;
  top: 0;
  left: 0;
  will-change: transform;
}
/* 缩放层：CSS zoom 让浏览器按目标分辨率重新渲染，避免 transform:scale 的拉伸模糊 */
.ft-viewport {
  position: relative;
}
.ft-svg {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  overflow: visible;
}

/* ── 家庭单元框 ── */
.ft-unit {
  position: absolute;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: 3px;
  padding: 10px;
  box-sizing: border-box;
  border: 1.5px solid #d1d5db;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.6);
  backdrop-filter: blur(2px);
  overflow: visible;
}

/* ── 成员卡片 ── */
.ft-card {
  position: relative;
  width: 88px;
  height: 120px;
  border-radius: 10px;
  background: var(--card-fill);
  border: 1.5px solid var(--card-stroke);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding-top: 12px;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  transition:
    box-shadow 0.15s,
    border-color 0.15s;
}
.ft-card:hover {
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14);
}
.ft-card.is-current {
  border-width: 2.5px;
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.2);
}
.ft-card.is-deceased {
  opacity: 0.75;
}
.ft-card.is-selected {
  outline: 2.5px solid #3d6e99;
  background: rgba(61, 110, 153, 0.08);
}

/* ── 批量选择勾选框 ── */
.ft-select-check {
  position: absolute;
  top: -8px;
  right: -8px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid #aaa;
  background: #fff;
  z-index: 10;
  cursor: pointer;
  box-sizing: border-box;
}
.ft-select-check.is-checked {
  background: #3d6e99;
  border-color: #3d6e99;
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
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--avatar-fill);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
}
.ft-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ft-avatar-text {
  font-size: 16px;
  font-weight: 700;
  color: var(--card-stroke);
  line-height: 1;
}

/* ── 名字 ── */
.ft-card-name {
  margin-top: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--name-fill);
  text-align: center;
  max-width: 76px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ft-card-kinship {
  margin-top: 2px;
  font-size: 10px;
  font-weight: 400;
  color: var(--name-fill);
  opacity: 0.7;
  text-align: center;
  max-width: 76px;
  line-height: 1.3;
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
  background: rgba(30, 30, 40, 0.88);
  color: #fff;
  font-size: 11px;
  line-height: 1.4;
  padding: 4px 8px;
  border-radius: 6px;
  pointer-events: none;
  z-index: 9999;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
}
.ft-card[data-tooltip]:hover::before {
  content: "";
  position: absolute;
  bottom: calc(100% + 2px);
  left: 50%;
  transform: translateX(-50%);
  border: 5px solid transparent;
  border-top-color: rgba(30, 30, 40, 0.88);
  pointer-events: none;
  z-index: 9999;
}

/* ── 父母来源芯片 ── */
.ft-parent-chips {
  position: absolute;
  top: 4px;
  left: 6px;
  display: flex;
  gap: 4px;
  z-index: 10;
  pointer-events: none;
}
.ft-parent-chip {
  display: flex;
  align-items: center;
  gap: 3px;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid #c8dae5;
  border-radius: 20px;
  padding: 2px 7px 2px 3px;
  box-shadow: 0 1px 4px rgba(40, 55, 75, 0.1);
}
.ft-parent-chip--male {
  border-color: rgba(61, 110, 153, 0.45);
  background: rgba(237, 243, 250, 0.95);
}
.ft-parent-chip--male .ft-chip-av {
  background: #b0cce0;
}
.ft-parent-chip--male .ft-chip-initials {
  color: #3d6e99;
}
.ft-parent-chip--male .ft-chip-name {
  color: #1c3f62;
}
.ft-parent-chip--female {
  border-color: rgba(176, 80, 112, 0.4);
  background: rgba(250, 238, 242, 0.95);
}
.ft-parent-chip--female .ft-chip-av {
  background: #e8b8c5;
}
.ft-parent-chip--female .ft-chip-initials {
  color: #b05070;
}
.ft-parent-chip--female .ft-chip-name {
  color: #7a2840;
}
.ft-chip-av {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #c5d9e5;
  overflow: hidden;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.ft-chip-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ft-chip-initials {
  font-size: 9px;
  font-weight: 700;
  color: #3d6e99;
  line-height: 1;
}
.ft-chip-name {
  font-size: 10px;
  font-weight: 500;
  color: #2e5e7e;
  white-space: nowrap;
}

/* ── 角标 ── */
.ft-badge {
  position: absolute;
  font-size: 9px;
  font-weight: 600;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  pointer-events: none;
}
.ft-badge-marriage {
  top: 4px;
  right: 4px;
  background: #fdf0e8;
  border: 1px solid #e8c9a8;
  color: #8a4a22;
}
.ft-badge-adopted {
  bottom: 4px;
  left: 4px;
  background: #eef8f5;
  border: 1px solid #8fd4c0;
  color: #2e6259;
}
.ft-badge-deceased {
  bottom: 4px;
  right: 4px;
  background: transparent;
  border: none;
  font-size: 12px;
  pointer-events: auto;
  cursor: default;
}

/* ── 路径节点高亮 ── */
.ft-card.is-path-node {
  box-shadow:
    0 0 0 2.5px #f97316,
    0 4px 14px rgba(249, 115, 22, 0.18);
  border-color: #f97316;
}

/* 布局样式扩展点：后续新增 layout 模式时，在这里按 .layout-xxx 覆盖卡片视觉 */
.ft-wrap.layout-vertical .ft-card {
  --layout-style-anchor: initial;
}


</style>

<style>
/* ── 右键菜单（全局，不 scoped）── */
.ft-ctx {
  position: fixed;
  z-index: 9999;
  background: #fff;
  border: 1px solid rgba(200, 196, 188, 0.6);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
  padding: 4px 0;
  min-width: 130px;
  backdrop-filter: blur(8px);
}
.ft-ctx-item {
  padding: 8px 16px;
  font-size: 13px;
  cursor: pointer;
  color: #333;
  transition: background 0.15s;
}
.ft-ctx-item:hover {
  background: rgba(141, 168, 188, 0.15);
}
.ft-ctx-item.danger {
  color: #ef4444;
}
.ft-ctx-sep {
  height: 1px;
  background: rgba(200, 196, 188, 0.5);
  margin: 3px 0;
}
</style>
