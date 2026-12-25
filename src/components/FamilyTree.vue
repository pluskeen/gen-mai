<template>
  <div
    ref="containerRef"
    class="ft-wrap"
    :class="[
      `layout-${props.layoutMode}`,
      `density-${props.density}`,
      `chrome-${props.chrome}`,
      `card-style-${props.cardStyle}`,
      { 'is-panning': isPanning },
    ]"
    :style="{
      '--card-w': metrics.cardW + 'px',
      '--card-h': metrics.cardH + 'px',
      '--ft-content-scale': String(metrics.contentScale ?? 1),
    }"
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
            padding: `${metrics.padY}px ${metrics.padX}px`,
            '--spouse-gap': metrics.spouseGap + 'px',
            '--marriage-y': marriageOffsetY + 'px',
          }"
        >
          <!-- 父母来源芯片（左上角） -->
          <div v-if="u.parentChips?.length && props.chrome !== 'minimal'" class="ft-parent-chips">
            <div
              v-for="chip in u.parentChips"
              :key="chip.id"
              class="ft-parent-chip"
              :class="chip.gender === 'female' ? 'ft-parent-chip--female' : 'ft-parent-chip--male'"
            >
              <span class="ft-chip-role">{{ chip.gender === 'female' ? '母' : '父' }}</span>
              <span class="ft-chip-sep">·</span>
              <span class="ft-chip-name">{{ chip.name }}</span>
            </div>
          </div>
          <!-- 配偶在别的单元（一妻多夫等）的提示芯片（右上角） -->
          <div v-if="u.sharedSpouses?.length && props.chrome !== 'minimal'" class="ft-spouse-chips">
            <div
              v-for="sp in u.sharedSpouses"
              :key="sp.id"
              class="ft-parent-chip ft-spouse-chip"
              :class="sp.gender === 'female' ? 'ft-parent-chip--female' : 'ft-parent-chip--male'"
              :title="`${sp.label}：${sp.name}（见另一家庭单元）`"
            >
              <span class="ft-chip-role">{{ sp.label }}</span>
              <span class="ft-chip-sep">·</span>
              <span class="ft-chip-name">{{ sp.name }}</span>
            </div>
          </div>
          <!-- 成员卡片 + 配偶间婚姻短线 -->
          <template v-for="(card, cardIdx) in u.cards" :key="card.id">
            <div
              v-if="cardIdx > 0"
              class="ft-marriage-link"
              :class="{
                'is-divorced': card.isDivorced,
                'is-partner': card.isPartner,
                'is-path': isMarriageLinkOnPath(u.cards[cardIdx - 1], card),
                'is-dimmed': !!hoveredPathInfo && !isMarriageLinkOnPath(u.cards[cardIdx - 1], card),
              }"
              :title="card.isPartner ? '非婚伴侣' : card.isDivorced ? '离异' : '配偶'"
            />
            <FamilyTreeCard
              :card="card"
              :select-mode="selectMode"
              :selected="selectedIds.has(card.id)"
              :is-path-node="!!(hoveredPathInfo && hoveredPathInfo.pathMemberIds.has(card.id) && !card.isCurrent)"
              :kinship-entry="kinshipTitles.get(card.id) ?? null"
              :is-kinship-loading="isKinshipLoading"
              :chrome="props.chrome"
              :card-style="props.cardStyle"
              :show-sensitive-tags="props.showSensitiveTags"
              :orientation="useLandscapeCard ? 'landscape' : 'portrait'"
              :preview-state="previewStateOf(card.id)"
              @click="onCardClick"
              @contextmenu="onCardCtx"
              @hover="onCardHover"
              @hover-end="onCardHoverEnd"
              @toggle-select="(id) => emit('toggle-select', id)"
            />
          </template>
          <!-- 树支展开 / 收起 -->
          <button
            v-if="u.branchFold"
            type="button"
            class="ft-branch-fold"
            :class="{ 'is-expanded': u.branchFold.expanded }"
            :aria-label="u.branchFold.expanded ? '收起下级' : `展开 ${u.branchFold.count} 个下级`"
            :title="u.branchFold.expanded ? '收起下级' : `展开 ${u.branchFold.count} 个下级`"
            @mousedown.stop
            @touchstart.stop
            @click.stop="toggleBranch(u.id)"
          >
            <span aria-hidden="true">{{ u.branchFold.expanded ? "−" : "+" }}</span>
          </button>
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
      @manage-marriage="doManageMarriage"
      @spouse-member="doSpouseMember"
      @quick-add="doQuickAdd"
      @delete="doDelete"
    />
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useKinshipTitles } from "../composables/useKinshipTitles";
import { useViewportPanZoom } from "../composables/useViewportPanZoom";
import { DEFAULT_EDGE_STYLE } from "../config/edgeStyles";
import { DEFAULT_LAYOUT_MODE } from "../config/layoutModes";
import { CHILD_TYPES } from "../config/relationTypes";
import { LayoutMode } from "../config/layoutModes";
import {
  CardStyle,
  ChromeMode,
  Density,
  getOrientedCardMetrics,
} from "../config/viewSchemes";
import {
  buildDefaultExpandedParentIds,
  buildFamilyLayout,
  layoutDirectionOf,
  reconcileExpandedParentIds,
} from "../diagram";
import { buildFamilyEdges, findHighlightedPath } from "../diagram/edges";
import {
  findSpouseChildHighlight,
  resolveHoverHighlight,
} from "../diagram/edges/spouseHighlight";
import FamilyTreeCard from "./FamilyTreeCard.vue";
import FamilyTreeContextMenu from "./FamilyTreeContextMenu.vue";
import FamilyTreeEdges from "./FamilyTreeEdges.vue";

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
  density: { type: String, default: Density.DEFAULT },
  chrome: { type: String, default: ChromeMode.FULL },
  cardStyle: { type: String, default: CardStyle.PORTRAIT },
  /** 展示非婚生等敏感标签（编辑页开启；分享页默认关闭） */
  showSensitiveTags: { type: Boolean, default: false },
  titleAliases: { type: Object, default: () => ({}) },
  /**
   * 提交包预览标记（§8.3.1）；null = 未预览。
   * { memberAdded, memberChanged, memberRemoved, relationAdded, relationChanged, relationRemoved }
   */
  previewMarks: { type: Object, default: null },
});

/** 已展开子树的父单元 mainId；null = 默认全展开 */
const expandedParentIds = ref(null);
/** 上一轮可折叠父节点，用于改谱后合并展开集 */
const lastFoldableIds = ref(new Set());

/** 从当前布局反推展开集，避免再算一遍族谱图 */
function expandedIdsFromLayout() {
  const ids = new Set();
  for (const u of layoutUnits.value) {
    if (u.branchFold?.expanded) ids.add(u.id);
  }
  return ids;
}

function toggleBranch(unitMainId) {
  const next = new Set(expandedParentIds.value ?? expandedIdsFromLayout());
  if (next.has(unitMainId)) next.delete(unitMainId);
  else next.add(unitMainId);
  expandedParentIds.value = next;
  nextTick(() => {
    clearCurrentIfHidden();
    scheduleFitView();
  });
}

/** 收起后若本人已不在可见树上，取消选中，避免「选中却看不见」 */
function clearCurrentIfHidden() {
  const cur = props.currentMember?.id;
  if (cur == null) return;
  const visible = layoutUnits.value.some(
    (u) => u.id === cur || u.cards?.some((c) => c.id === cur),
  );
  if (!visible) emit("member-click", null);
}

const isLandscape = computed(
  () => layoutDirectionOf(props.layoutMode) === LayoutMode.HORIZONTAL,
);
/** 横卡视觉：横向树，或方案指定横名条 */
const useLandscapeCard = computed(
  () => isLandscape.value || props.cardStyle === CardStyle.NAMEPLATE,
);
const metrics = computed(() =>
  getOrientedCardMetrics(props.density, { landscape: useLandscapeCard.value }),
);
/** 竖向并排时婚姻短线的垂直偏移；横版叠放时不用 */
const marriageOffsetY = computed(() =>
  isLandscape.value ? 0 : Math.round(metrics.value.cardH * (58 / 120)),
);
const cardMetrics = computed(() => ({
  cardW: metrics.value.cardW,
  cardH: metrics.value.cardH,
  padX: metrics.value.padX,
  padY: metrics.value.padY,
  spouseGap: metrics.value.spouseGap,
  landscape: metrics.value.landscape,
}));
const emit = defineEmits([
  "member-click",
  "edit-member",
  "manage-marriage",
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
const {
  kinshipTitles,
  isLoading: isKinshipLoading,
  recompute: recomputeKinship,
  flushDeferred: flushDeferredKinship,
} = useKinshipTitles();

watch(
  [
    () => props.currentMember,
    () => props.members,
    () => props.relationships,
    () => props.titleAliases,
  ],
  ([member, members, relationships, aliases]) => {
    // 拖动视口期间推迟：算称呼要遍历全图并分块占用主线程，此时算会直接抢走平移的帧
    recomputeKinship(member, members, relationships, aliases ?? {}, {
      defer: isPanning.value,
    });
  },
  { immediate: true, deep: true },
);

// 松手后把拖动期间积压的那一次补算
watch(isPanning, (panning) => {
  if (!panning) flushDeferredKinship();
});

let _fitTimer = null;
function scheduleFitView() {
  clearTimeout(_fitTimer);
  nextTick(() => {
    clearTimeout(_fitTimer);
    _fitTimer = setTimeout(() => fitView(canvas.value), 50);
  });
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  构建家庭单元 + 树结构 + 布局
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const layoutUnits = computed(() => {
  const m = metrics.value;
  return buildFamilyLayout({
    mode: props.layoutMode,
    members: props.members,
    relationships: props.relationships,
    currentMemberId: props.currentMember?.id ?? null,
    expandedParentIds: expandedParentIds.value,
    options: {
      cardW: m.cardW,
      cardH: m.cardH,
      padX: m.padX,
      padY: m.padY,
      siblingGap: m.siblingGap,
      generationGap: m.generationGap,
      spouseGap: m.spouseGap,
    },
  });
});

// 切换布局方向：重置展开；疏密 / 展开变化：只适配画布
watch(
  () => props.layoutMode,
  (mode, prev) => {
    if (mode !== prev) {
      expandedParentIds.value = null;
      lastFoldableIds.value = buildDefaultExpandedParentIds({
        members: props.members,
        relationships: props.relationships,
      });
    }
    scheduleFitView();
  },
);

watch(
  () => props.density,
  () => scheduleFitView(),
);

watch(
  () => props.cardStyle,
  () => scheduleFitView(),
);

// 改谱：仅当可折叠父节点集合变化时合并展开集（改姓名等不打扰视口）
watch(
  () => [props.members, props.relationships],
  () => {
    const nextFoldable = buildDefaultExpandedParentIds({
      members: props.members,
      relationships: props.relationships,
    });
    const prevFold = lastFoldableIds.value;
    const foldChanged =
      nextFoldable.size !== prevFold.size ||
      [...nextFoldable].some((id) => !prevFold.has(id));
    const prevExpanded = expandedParentIds.value;
    const reconciled = reconcileExpandedParentIds(
      prevExpanded,
      prevFold,
      nextFoldable,
    );
    lastFoldableIds.value = nextFoldable;

    const expandedSame =
      (reconciled == null && prevExpanded == null) ||
      (reconciled != null &&
        prevExpanded != null &&
        reconciled.size === prevExpanded.size &&
        [...reconciled].every((id) => prevExpanded.has(id)));
    if (!expandedSame) expandedParentIds.value = reconciled;
    if (foldChanged || !expandedSame) scheduleFitView();
  },
  { deep: true, immediate: true },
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

// 当前 hover 高亮信息（为 null 表示无可高亮内容）：路径高亮 + 悬停配偶时其子女线。
// 有本人基准（选中态）时只走路径高亮，配偶子女高亮仅在未选中时生效，避免两条无关高亮叠加
const hoveredPathInfo = computed(() =>
  resolveHoverHighlight({
    currentMemberId: props.currentMember?.id ?? null,
    pathInfo: findHighlightedPath({
      layoutUnits: layoutUnits.value,
      relationships: props.relationships,
      members: props.members,
      currentMemberId: props.currentMember?.id ?? null,
      hoveredMemberId: hoveredMemberId.value,
    }),
    spouseInfo: findSpouseChildHighlight({
      layoutUnits: layoutUnits.value,
      relationships: props.relationships,
      hoveredMemberId: hoveredMemberId.value,
    }),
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

/** 婚姻短线两端都在路径上时高亮（含同单元夫妻） */
function isMarriageLinkOnPath(prevCard, card) {
  const info = hoveredPathInfo.value;
  if (!info || !prevCard || !card) return false;
  return info.pathMemberIds.has(prevCard.id) && info.pathMemberIds.has(card.id);
}

const svgEdges = computed(() => {
  const m = metrics.value;
  return buildFamilyEdges({
    layoutUnits: layoutUnits.value,
    relationships: props.relationships,
    layoutMode: layoutDirectionOf(props.layoutMode),
    edgeStyle: props.edgeStyle,
    edgeWidth: m.edgeWidth,
    softWidth: m.softWidth,
    highlightedEdgeKeys: hoveredPathInfo.value?.edgeKeys ?? null,
    previewEdgeIds: previewEdgeSets.value,
  });
});

// ── 提交包预览标记（§8.3.1）──
// 预览时树是「临时应用后的图」：删除的成员 / 关系仍留在图里，靠标记显示为幽灵。
const previewMemberStates = computed(() => {
  const marks = props.previewMarks;
  const map = new Map();
  if (!marks) return map;
  for (const id of marks.memberAdded ?? []) map.set(id, "added");
  for (const id of marks.memberChanged ?? []) map.set(id, "changed");
  for (const id of marks.memberRemoved ?? []) map.set(id, "removed");
  return map;
});

const previewEdgeSets = computed(() => {
  const marks = props.previewMarks;
  if (!marks) return null;
  return {
    added: new Set((marks.relationAdded ?? []).map(String)),
    changed: new Set((marks.relationChanged ?? []).map(String)),
    removed: new Set((marks.relationRemoved ?? []).map(String)),
  };
});

function previewStateOf(memberId) {
  return previewMemberStates.value.get(memberId) ?? null;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  右键 / 长按菜单
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const ctx = reactive({ visible: false, x: 0, y: 0, member: null });

function memberCanManageChildren(member) {
  if (!member) return false;
  if (member.isSpouseMember) return true;
  return props.relationships.some(
    (r) => CHILD_TYPES.has(r.relationType) && r.memberId === member.id,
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
function doManageMarriage() {
  closeCtx();
  emit("manage-marriage", ctx.member);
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
  focusMember(memberId, layoutUnits.value, canvas.value, cardMetrics.value);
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

/* ── 平移层：处理 translate；仅拖动时提升合成层，静止时按屏幕像素重绘 ── */
.ft-pan {
  position: absolute;
  top: 0;
  left: 0;
}
.ft-wrap.is-panning .ft-pan {
  will-change: transform;
}
/* 拖动期间只关布局过渡和倾斜：卡片仍要能接收指针，
   否则「按下 → 拖动标记生效 → 卡片不再命中 → click 无处可去」，点卡片就选不中人了 */
.ft-wrap.is-panning .ft-card-face {
  transition: none !important;
  /* 拖动开始时鼠标可能正停在卡片上，倾斜会冻结在当前角度，这里直接压回水平 */
  transform: none !important;
}
/* 拖动中不需要 hover 阴影与倾斜，静态观感反而更稳 */
.ft-wrap.is-panning .ft-card:hover .ft-card-face {
  box-shadow: var(--gm-shadow-sm, 0 1px 6px rgba(50, 42, 30, 0.07));
}
.ft-wrap.is-panning .ft-card-kinship {
  animation: none;
}
/* 缩放层：CSS zoom 让浏览器按目标分辨率重新渲染，避免 transform:scale 的拉伸模糊 */
.ft-viewport {
  position: relative;
}

/* ── 家庭单元框（纸笺） ── */
.ft-unit {
  position: absolute;
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  justify-content: center;
  gap: 0;
  box-sizing: border-box;
  border: 1px solid rgba(90, 80, 60, 0.18);
  border-radius: 10px;
  background: rgba(243, 238, 228, 0.55);
  overflow: visible;
}

/* 横版：横卡纵向叠放 */
.ft-wrap.layout-horizontal .ft-unit {
  flex-direction: column;
  align-items: stretch;
}

/* 单元内配偶婚姻短线（宽度计入 spouseGap） */
.ft-marriage-link {
  width: var(--spouse-gap, 12px);
  height: 2px;
  margin-top: var(--marriage-y, 58px);
  flex-shrink: 0;
  background: var(--gm-marriage-line, #5f7a86);
  border-radius: 1px;
  opacity: 0.85;
  transition:
    opacity 0.15s,
    background 0.15s,
    height 0.15s,
    width 0.15s,
    box-shadow 0.15s;
}

/* 横版婚姻短线：竖向连接叠放的横卡 */
.ft-wrap.layout-horizontal .ft-marriage-link {
  width: 2px;
  height: var(--spouse-gap, 10px);
  margin-top: 0;
  margin-left: auto;
  margin-right: auto;
  align-self: center;
}

.ft-wrap.chrome-minimal .ft-marriage-link {
  opacity: 0.45;
  height: 1.5px;
  box-shadow: none;
}
/* 离婚 / 伴侣 / 正式配偶：统一实线短线（状态仅用透明度区分） */
.ft-marriage-link.is-divorced {
  opacity: 0.7;
}
.ft-marriage-link.is-partner {
  opacity: 0.8;
}
.ft-marriage-link.is-path {
  background: var(--gm-path, #9a6b3f);
  height: 2.5px;
  opacity: 1;
  box-shadow: 0 0 0 1px var(--gm-path-soft, rgba(154, 107, 63, 0.25));
}
.ft-wrap.layout-horizontal .ft-marriage-link.is-path {
  width: 2.5px;
}
.ft-marriage-link.is-dimmed {
  opacity: 0.22;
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
.ft-spouse-chips {
  position: absolute;
  top: 4px;
  right: 6px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  z-index: 10;
  pointer-events: none;
}
.ft-spouse-chip {
  border-style: dashed;
}
.ft-parent-chip {
  display: flex;
  align-items: center;
  gap: 2px;
  background: rgba(243, 238, 228, 0.96);
  border: 1px solid rgba(90, 80, 60, 0.2);
  border-radius: 4px;
  padding: calc(2px * var(--ft-content-scale, 1)) calc(7px * var(--ft-content-scale, 1));
  box-shadow: var(--gm-shadow-sm);
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: calc(10px * var(--ft-content-scale, 1));
  line-height: 1.3;
  white-space: nowrap;
}
.ft-parent-chip--male {
  border-color: rgba(74, 106, 124, 0.4);
  background: rgba(232, 236, 232, 0.96);
  color: #2f3f48;
}
.ft-parent-chip--male .ft-chip-role {
  color: var(--gm-male, #3f5c6e);
}
.ft-parent-chip--female {
  border-color: rgba(154, 90, 98, 0.4);
  background: rgba(239, 232, 228, 0.96);
  color: #4a3034;
}
.ft-parent-chip--female .ft-chip-role {
  color: var(--gm-female, #8a4a52);
}
.ft-chip-role {
  font-weight: 700;
}
.ft-chip-sep {
  opacity: 0.6;
}
.ft-chip-name {
  font-weight: 500;
}

/* 布局样式扩展点：后续新增 layout 模式时，在这里按 .layout-xxx 覆盖卡片视觉 */
.ft-wrap.layout-vertical .ft-card {
  --layout-style-anchor: initial;
}

/* ── 树支展开 / 收起 ── */
.ft-branch-fold {
  position: absolute;
  left: 50%;
  bottom: -13px;
  transform: translateX(-50%);
  z-index: 12;
  width: 22px;
  height: 22px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid rgba(90, 80, 60, 0.28);
  background: rgba(243, 238, 228, 0.96);
  color: var(--gm-ink-muted, #7a756c);
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 15px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  box-shadow: var(--gm-shadow-sm);
  transition:
    background 0.12s,
    border-color 0.12s,
    color 0.12s;
}
.ft-branch-fold:hover {
  color: var(--gm-ink, #3a3832);
  border-color: rgba(74, 106, 124, 0.45);
  background: rgba(232, 236, 232, 0.98);
}
.ft-branch-fold.is-expanded {
  color: var(--gm-male, #3f5c6e);
  border-color: rgba(74, 106, 124, 0.5);
}
</style>
