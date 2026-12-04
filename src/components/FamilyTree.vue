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
        <FamilyTreeEdges :canvas="canvas" :edges="svgEdges" :dimmed="!!hoveredPathInfo" />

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
              :class="chip.gender === 'female' ? 'ft-parent-chip--female' : 'ft-parent-chip--male'"
            >
              <div class="ft-chip-av">
                <img v-if="chip.avatar" :src="chip.avatar" class="ft-chip-img" />
                <span v-else class="ft-chip-initials">{{ chip.name?.charAt(0) }}</span>
              </div>
              <span class="ft-chip-name">{{ chip.name }}</span>
            </div>
          </div>
          <!-- 成员卡片 -->
          <FamilyTreeCard
            v-for="card in u.cards"
            :key="card.id"
            :card="card"
            :select-mode="selectMode"
            :selected="selectedIds.has(card.id)"
            :is-path-node="!!(hoveredPathInfo && hoveredPathInfo.pathMemberIds.has(card.id) && !card.isCurrent)"
            :kinship-entry="kinshipTitles.get(card.id) ?? null"
            :is-kinship-loading="isKinshipLoading"
            @click="onCardClick"
            @contextmenu="onCardCtx"
            @hover="onCardHover"
            @hover-end="onCardHoverEnd"
            @toggle-select="(id) => emit('toggle-select', id)"
          />
        </div>
      </div>
    </div>

    <FamilyTreeContextMenu
      :visible="ctx.visible"
      :x="ctx.x"
      :y="ctx.y"
      :member="ctx.member"
      :can-manage-children="ctxCanManageChildren"
      @edit="doEdit"
      @manage-relation="doManageRelation"
      @spouse-member="doSpouseMember"
      @quick-add="doQuickAdd"
      @delete="doDelete"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useKinshipTitles } from "../composables/useKinshipTitles";
import { useViewportPanZoom } from "../composables/useViewportPanZoom";
import { DEFAULT_EDGE_STYLE } from "../config/edgeStyles";
import { DEFAULT_LAYOUT_MODE } from "../config/layoutModes";
import { PARENT_FIRST_TYPES } from "../config/relationTypes";
import { buildFamilyLayout } from "../diagram";
import { buildFamilyEdges, findHighlightedPath } from "../diagram/edges";
import FamilyTreeCard from "./FamilyTreeCard.vue";
import FamilyTreeContextMenu from "./FamilyTreeContextMenu.vue";
import FamilyTreeEdges from "./FamilyTreeEdges.vue";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  常量
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const CARD_W = 88;
const CARD_H = 120;
const PAD_X = 10; // 单元左右内边距
const PAD_Y = 10; // 单元上下内边距
const H_GAP = 50; // 同层单元水平间距
const V_GAP = 90; // 层间垂直间距
const SPOUSE_GAP = 3; // 夫妻卡片横向间距
const UNIT_H = CARD_H + PAD_Y * 2;
const CARD_METRICS = { cardW: CARD_W, cardH: CARD_H, padX: PAD_X, padY: PAD_Y, spouseGap: SPOUSE_GAP };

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
const {
  containerRef,
  viewportRef,
  currentZoom,
  panStyle,
  zoomStyle,
  isPanning,
  panMoved,
  onWheel,
  onPanStart,
  onPanMove,
  onPanEnd,
  bindTouchListeners,
  zoomIn,
  zoomOut,
  resetView,
  fitView,
  focusMember,
} = useViewportPanZoom();

function onBgClick() {
  if (!panMoved.value) emit("member-click", null);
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
  if (isPanning.value || props.selectMode) return;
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
//  右键 / 长按菜单
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const ctx = reactive({ visible: false, x: 0, y: 0, member: null });

function memberCanManageChildren(member) {
  if (!member) return false;
  if (member.isSpouseMember) return true;
  if ((member.biologicalChildIds?.length ?? 0) > 0) return true;
  return props.relationships.some(
    (r) => PARENT_FIRST_TYPES.has(r.relationType) && r.memberId === member.id,
  );
}

const ctxCanManageChildren = computed(() => memberCanManageChildren(ctx.member));

function onCardCtx(e, card) {
  if (props.readonly || props.selectMode) return;
  onPanEnd();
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
function doManageRelation() {
  closeCtx();
  emit("manage-relation", ctx.member);
}
function doSpouseMember() {
  closeCtx();
  emit("spouse-member-manage", ctx.member);
}
function doQuickAdd(mode = "child") {
  closeCtx();
  emit("quick-add", { member: ctx.member, mode });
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

onMounted(() => {
  document.addEventListener("click", closeCtx, true);
  bindTouchListeners();
});
onBeforeUnmount(() => document.removeEventListener("click", closeCtx, true));

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  暴露给父组件
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function fitViewWrapped() {
  fitView(canvas.value);
}
function focusMemberWrapped(memberId) {
  focusMember(memberId, layoutUnits.value, canvas.value, CARD_METRICS);
}

function getExportTarget() {
  return {
    el: viewportRef.value,
    width: canvas.value.w,
    height: canvas.value.h,
  };
}

defineExpose({
  zoomIn,
  zoomOut,
  resetView,
  fitView: fitViewWrapped,
  focusMember: focusMemberWrapped,
  currentZoom,
  getExportTarget,
});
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

/* ── 家庭单元框（纸笺） ── */
.ft-unit {
  position: absolute;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: 3px;
  padding: 10px;
  box-sizing: border-box;
  border: 1px solid rgba(90, 80, 60, 0.18);
  border-radius: 10px;
  background: rgba(243, 238, 228, 0.55);
  overflow: visible;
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
  background: rgba(243, 238, 228, 0.96);
  border: 1px solid rgba(90, 80, 60, 0.2);
  border-radius: 4px;
  padding: 2px 7px 2px 3px;
  box-shadow: var(--gm-shadow-sm);
}
.ft-parent-chip--male {
  border-color: rgba(74, 106, 124, 0.4);
  background: rgba(232, 236, 232, 0.96);
}
.ft-parent-chip--male .ft-chip-av {
  background: #c5d0d4;
}
.ft-parent-chip--male .ft-chip-initials {
  color: var(--gm-male, #3f5c6e);
}
.ft-parent-chip--male .ft-chip-name {
  color: #2f3f48;
}
.ft-parent-chip--female {
  border-color: rgba(154, 90, 98, 0.4);
  background: rgba(239, 232, 228, 0.96);
}
.ft-parent-chip--female .ft-chip-av {
  background: #d8c6c4;
}
.ft-parent-chip--female .ft-chip-initials {
  color: var(--gm-female, #8a4a52);
}
.ft-parent-chip--female .ft-chip-name {
  color: #4a3034;
}
.ft-chip-av {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #c5d0d4;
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
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 9px;
  font-weight: 700;
  color: var(--gm-male, #3f5c6e);
  line-height: 1;
}
.ft-chip-name {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 10px;
  font-weight: 500;
  color: var(--gm-text-primary, #3a3832);
  white-space: nowrap;
}

/* 布局样式扩展点：后续新增 layout 模式时，在这里按 .layout-xxx 覆盖卡片视觉 */
.ft-wrap.layout-vertical .ft-card {
  --layout-style-anchor: initial;
}
</style>
