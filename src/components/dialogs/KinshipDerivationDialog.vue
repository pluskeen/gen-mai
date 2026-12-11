<template>
  <el-dialog
    :model-value="modelValue"
    width="620px"
    align-center
    append-to-body
    class="kd-dialog"
    :close-on-click-modal="false"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <template #header>
      <div class="kd-header">
        <span class="kd-header-title">称呼推导</span>
        <span class="kd-header-pair">
          <span class="kd-pair-name">{{ baseName || '我' }}</span>
          <span class="kd-pair-arrow" aria-hidden="true">→</span>
          <span class="kd-pair-name">{{ targetName || '（目标）' }}</span>
        </span>
      </div>
    </template>

    <div v-if="entry" class="kd-body">
      <!-- 结论 -->
      <div class="kd-result">
        <div class="kd-result-main">
          <div v-for="(t, i) in titleLines" :key="i" class="kd-title">{{ t }}</div>
          <div v-if="!titleLines.length" class="kd-title kd-title--none">无可推导称呼</div>
        </div>
        <div class="kd-result-meta">
          <el-tag v-for="t in entry.tags ?? []" :key="t.text" size="small"
            :type="t.sensitive ? 'warning' : 'info'" effect="plain">{{ t.text }}</el-tag>
          <span v-if="!entry.tags?.length" class="kd-muted">无附加标签</span>
        </div>
      </div>

      <!-- 阶梯瀑布图 -->
      <div class="kd-section">
        <div class="kd-section-head">
          <span class="kd-section-title">推导路径</span>
          <span class="kd-section-note">
            <span class="kd-legend-item"><i class="kd-dot kd-dot--up" />上行</span>
            <span class="kd-legend-item"><i class="kd-dot kd-dot--down" />下行</span>
            <span class="kd-legend-item"><i class="kd-dot kd-dot--sibling" />同辈</span>
            <span class="kd-legend-item"><i class="kd-dot kd-dot--spouse" />配偶</span>
          </span>
        </div>

        <div v-if="steps.length > 1" class="kd-chart-wrap">
          <svg class="kd-chart" :viewBox="`0 0 ${chart.width} ${chart.height}`"
            :style="{ width: chart.width + 'px', height: chart.height + 'px' }" role="img" :aria-label="chartAriaLabel">
            <!-- 世代基准线 -->
            <line v-for="g in chart.gridLines" :key="`g${g.level}`"
              :x1="chart.padX - 14" :x2="chart.width - chart.padX + 14"
              :y1="g.y" :y2="g.y" class="kd-grid" />
            <text v-for="g in chart.gridLines" :key="`gt${g.level}`"
              :x="6" :y="g.y + 3" class="kd-grid-label">{{ g.text }}</text>

            <!-- 连接线（正交折线，呈现阶梯） -->
            <path v-for="(seg, i) in chart.segments" :key="`s${i}`" :d="seg.d"
              class="kd-link" :class="`kd-link--${seg.kind}`"
              :stroke-dasharray="seg.dashed ? '4 4' : null" />

            <!-- 节点 -->
            <g v-for="(n, i) in chart.nodes" :key="n.id" class="kd-node"
              :class="[`kd-node--${n.kind}`, { 'kd-node--target': n.isTarget }]">
              <circle :cx="n.x" :cy="n.y" :r="n.isTarget || n.isBase ? 15 : 12.5" />
              <text :x="n.x" :y="n.y + 4" class="kd-node-glyph">{{ nodeGlyph(n) }}</text>
              <text :x="n.x" :y="n.y - (n.isTarget || n.isBase ? 24 : 21)" class="kd-node-label">{{ nodeTitle(n) }}</text>
              <text v-if="nodeSubLabel(n)" :x="n.x" :y="n.y + (n.isTarget || n.isBase ? 30 : 26)" class="kd-node-sub">{{ nodeSubLabel(n) }}</text>
            </g>
          </svg>
        </div>
        <div v-else class="kd-empty-line">该成员与基准人无中间路径（直接关系）。</div>
      </div>

      <!-- 时间线清单 -->
      <div class="kd-section">
        <div class="kd-section-head">
          <span class="kd-section-title">逐步推导</span>
          <span class="kd-section-note">{{ steps.length - 1 }} 步</span>
        </div>
        <ol class="kd-steps">
          <li v-for="(s, i) in steps" :key="s.id" class="kd-step"
            :class="[`kd-step--${s.kind}`, { 'kd-step--edge': s.isBase || s.isTarget }]">
            <span class="kd-step-rail" aria-hidden="true">
              <i class="kd-step-dot" />
            </span>
            <span class="kd-step-body">
              <span class="kd-step-label">
                {{ s.label }}
                <span v-if="s.memberName" class="kd-step-sub">{{ s.memberName }}</span>
                <span v-else-if="s.sub" class="kd-step-sub">{{ s.sub }}</span>
              </span>
              <span class="kd-step-meta">
                <span class="kd-step-delta" :class="`kd-step-delta--${deltaDir(s)}`">{{
                  s.isBase ? '' : deltaText(s)
                }}</span>
                <span class="kd-step-gen">累计 {{ s.level >= 0 ? '+' : '' }}{{ s.level }} 代</span>
              </span>
            </span>
          </li>
        </ol>
      </div>

      <!-- 推导结果（词库候选） -->
      <div class="kd-section">
        <div class="kd-section-head">
          <span class="kd-section-title">推导结果</span>
          <span class="kd-section-note">
            词库命中 {{ resultList.length }} 项
            <el-button
              v-if="resultList.length > RESULT_PREVIEW"
              link
              type="primary"
              size="small"
              @click="showAllResults = !showAllResults"
            >
              {{ showAllResults ? '收起' : `展开全部 ${resultList.length} 项` }}
            </el-button>
          </span>
        </div>
        <div v-if="resultList.length" class="kd-candidates">
          <el-tag v-for="(r, i) in visibleResults" :key="`${r}-${i}`" size="small"
            :type="i === 0 ? 'primary' : 'info'" effect="plain">{{ r }}</el-tag>
          <span v-if="!showAllResults && resultList.length > RESULT_PREVIEW" class="kd-more">
            …还有 {{ resultList.length - RESULT_PREVIEW }} 项
          </span>
        </div>
        <div v-else class="kd-muted">词库未命中，结论由兜底规则生成。</div>
      </div>

      <!-- 修正说明 -->
      <div class="kd-section">
        <div class="kd-section-head">
          <span class="kd-section-title">修正说明</span>
          <span class="kd-section-note">{{ fixList.length }} 项修正</span>
        </div>
        <ol v-if="fixList.length" class="kd-fixes">
          <li v-for="(f, i) in fixList" :key="i" class="kd-fix">
            <span class="kd-fix-num">{{ i + 1 }}</span>
            <span class="kd-fix-text">{{ f }}</span>
          </li>
        </ol>
        <div v-else class="kd-muted">无修正，直查即得。</div>
      </div>

      <!-- 原始信息 -->
      <div class="kd-raw">
        <span class="kd-raw-item">原子链 <code>{{ atomChainText }}</code></span>
        <span class="kd-raw-item">路径类型 <code>{{ pathTypeText }}</code></span>
        <span v-if="entry.rank" class="kd-raw-item">排行 <code>#{{ entry.rank }}</code></span>
      </div>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { buildPathSteps, pathTypeLabel } from '../../utils/kinship/pathSteps'
import { fixTextOf } from '../../utils/kinship/uiResult'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  baseName: { type: String, default: '' },
  /** KinshipReview 表格里的一行（UIResult 展平） */
  entry: { type: Object, default: null },
  /** Map<memberId, name>，用于把路径中段解析成真实姓名 */
  memberNameMap: { type: Map, default: () => new Map() },
})

const emit = defineEmits(['update:modelValue'])

const targetName = computed(() => props.entry?.name ?? '')
const titleLines = computed(() => {
  const t = props.entry?.title
  if (!t) return []
  return String(t).split(' / ').filter(Boolean)
})
const resultList = computed(() => {
  const text = props.entry?.relationshipResultText
  if (!text) return []
  return String(text).split(' / ').filter(Boolean)
})
/** 候选词动辄二十余项，默认只露前几项，按需展开 */
const RESULT_PREVIEW = 6
const showAllResults = ref(false)
const fixList = computed(() => {
  const keys = props.entry?.debug?.appliedFixes
  if (!Array.isArray(keys)) return []
  return keys.map(fixTextOf).filter(Boolean)
})
const pathTypeText = computed(() => pathTypeLabel(props.entry?.debug?.pathType ?? null))
const visibleResults = computed(() =>
  showAllResults.value ? resultList.value : resultList.value.slice(0, RESULT_PREVIEW),
)

// 换一位目标人时重新收起候选列表
watch(
  () => props.entry?.memberId,
  () => { showAllResults.value = false },
)

const steps = computed(() =>
  buildPathSteps({
    relationCode: props.entry?.relationCode ?? null,
    baseName: props.baseName,
    targetName: targetName.value,
    pathType: props.entry?.debug?.pathType ?? null,
    memberIds: props.entry?.debug?.memberIds ?? [],
    nameOf: (id) => props.memberNameMap?.get(id) ?? null,
  }),
)

/** 等价的原子链，便于对照词库 key */
const atomChainText = computed(() => props.entry?.relationCode || '—')

/* ── 阶梯布局 ───────────────────────────────── */
// 按自然尺寸绘制（不随容器等比缩放），短路径居中、长路径横向滚动
const CH = Object.freeze({
  maxW: 620,
  stepW: 96,
  padX: 52,
  padY: 52,
  unitY: 38,
})

const chart = computed(() => {
  const list = steps.value
  if (list.length < 2) {
    return { width: CH.maxW, height: 120, padX: CH.padX, nodes: [], segments: [], gridLines: [] }
  }
  const levels = list.map((s) => s.level)
  const minL = Math.min(0, ...levels)
  const maxL = Math.max(0, ...levels)
  const contentW = CH.padX * 2 + (list.length - 1) * CH.stepW
  // 内容比容器窄时铺满容器，避免短路径缩成中间一小块
  const width = Math.max(contentW, CH.maxW)
  const height = CH.padY * 2 + (maxL - minL) * CH.unitY
  const yOf = (level) => CH.padY + (maxL - level) * CH.unitY
  const offsetX = (width - contentW) / 2

  const nodes = list.map((s, i) => ({
    ...s,
    x: offsetX + CH.padX + i * CH.stepW,
    y: yOf(s.level),
  }))

  const segments = []
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i]
    const b = nodes[i + 1]
    let d
    if (a.y === b.y) {
      d = `M ${a.x} ${a.y} H ${b.x}`
    } else {
      const mid = (a.x + b.x) / 2
      d = `M ${a.x} ${a.y} H ${mid} V ${b.y} H ${b.x}`
    }
    segments.push({ d, kind: b.kind, dashed: b.dashed })
  }

  const gridLines = []
  for (let l = minL; l <= maxL; l++) {
    gridLines.push({
      level: l,
      y: yOf(l),
      text: l === 0 ? '同辈' : l > 0 ? `+${l}` : `${l}`,
    })
  }

  return { width, height, padX: CH.padX, nodes, segments, gridLines }
})

const chartAriaLabel = computed(() =>
  steps.value.map((s) => s.label).join(' → '),
)

function deltaDir(step) {
  const prev = steps.value[steps.value.indexOf(step) - 1]
  if (!prev) return 'flat'
  if (step.level > prev.level) return 'up'
  if (step.level < prev.level) return 'down'
  return 'flat'
}

function deltaText(step) {
  const dir = deltaDir(step)
  if (dir === 'up') return '↑ 上一代'
  if (dir === 'down') return '↓ 下一代'
  return '→ 同辈'
}

/** 圆圈内的字：本人取姓名首字，其余优先取真实姓名首字 */
function nodeGlyph(node) {
  const name = node.memberName || (node.isBase ? props.baseName : null)
  if (name) return name.slice(0, 1)
  return node.label.slice(0, 1)
}

/** 节点上方标题：有真实姓名用姓名，否则用关系词 */
function nodeTitle(node) {
  if (node.isBase) return props.baseName || '我'
  return node.memberName || node.title || node.label
}

/** 节点下方副标题：上方已用姓名展示时有关系词则补一行，否则留空（避免与上方重复） */
function nodeSubLabel(node) {
  const top = nodeTitle(node)
  return node.label && node.label !== top ? node.label : null
}
</script>

<style scoped>
.kd-dialog :deep(.el-dialog__body) {
  padding-top: 8px;
  max-height: 68vh;
  overflow-y: auto;
}
.kd-header {
  display: flex;
  align-items: baseline;
  gap: 12px;
  flex-wrap: wrap;
}
.kd-header-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--gm-ink, #3a3832);
}
.kd-header-pair {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--gm-ink-muted, #7a756c);
}
.kd-pair-name {
  font-weight: 600;
  color: var(--gm-male, #3f5c6e);
}
.kd-pair-arrow { opacity: 0.6; }

.kd-body { display: flex; flex-direction: column; gap: 18px; }

/* ── 结论 ── */
.kd-result {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(154, 107, 63, 0.07);
  border: 1px solid rgba(154, 107, 63, 0.22);
}
.kd-result-main { min-width: 0; }
.kd-title {
  font-family: "Noto Serif SC", "Songti SC", serif;
  font-size: 22px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--gm-path, #9a6b3f);
}
.kd-title--none { font-size: 15px; color: var(--gm-ink-muted, #7a756c); }
.kd-result-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  justify-content: flex-end;
  padding-top: 2px;
}

/* ── 分节 ── */
.kd-section { display: flex; flex-direction: column; gap: 8px; }
.kd-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.kd-section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-ink, #3a3832);
  padding-left: 8px;
  border-left: 3px solid var(--gm-path, #9a6b3f);
  line-height: 1.2;
}
.kd-section-note {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  color: var(--gm-ink-muted, #7a756c);
}
.kd-legend-item { display: inline-flex; align-items: center; gap: 4px; }
.kd-dot {
  width: 7px; height: 7px; border-radius: 50%;
  display: inline-block;
}
.kd-dot--up { background: #5f7d72; }
.kd-dot--down { background: #9a6b3f; }
.kd-dot--sibling { background: #3f5c6e; }
.kd-dot--spouse { background: #8a4a52; }

/* ── 阶梯图 ── */
.kd-chart-wrap {
  overflow-x: auto;
  padding: 4px 0 2px;
  border-radius: 10px;
  background: rgba(243, 238, 228, 0.6);
  border: 1px solid rgba(196, 185, 168, 0.5);
}
.kd-chart { display: block; margin: 0 auto; }
.kd-grid {
  stroke: rgba(122, 117, 108, 0.18);
  stroke-width: 1;
  stroke-dasharray: 3 5;
}
.kd-grid-label {
  font-size: 9px;
  fill: var(--gm-ink-muted, #7a756c);
  text-anchor: start;
  opacity: 0.7;
}
.kd-link {
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.kd-link--up { stroke: #5f7d72; }
.kd-link--down { stroke: #9a6b3f; }
.kd-link--sibling { stroke: #3f5c6e; }
.kd-link--spouse { stroke: #8a4a52; }
.kd-link--self,
.kd-link--other { stroke: #8a939c; }

.kd-node circle {
  fill: #f7f3ea;
  stroke-width: 2;
}
.kd-node--self circle,
.kd-node--other circle { stroke: #8a939c; }
.kd-node--up circle { stroke: #5f7d72; }
.kd-node--down circle { stroke: #9a6b3f; }
.kd-node--sibling circle { stroke: #3f5c6e; }
.kd-node--spouse circle { stroke: #8a4a52; }
.kd-node--target circle { fill: rgba(154, 107, 63, 0.12); stroke-width: 2.5; }
.kd-node-glyph {
  font-size: 11px;
  font-weight: 700;
  fill: var(--gm-ink, #3a3832);
  text-anchor: middle;
  font-family: "Noto Serif SC", "Songti SC", serif;
}
.kd-node-label {
  font-size: 10px;
  font-weight: 600;
  fill: var(--gm-ink, #3a3832);
  text-anchor: middle;
}
.kd-node-sub {
  font-size: 8.5px;
  fill: var(--gm-ink-muted, #7a756c);
  text-anchor: middle;
  opacity: 0.75;
}
.kd-empty-line {
  font-size: 12px;
  color: var(--gm-ink-muted, #7a756c);
  padding: 14px;
  text-align: center;
  border-radius: 8px;
  background: rgba(243, 238, 228, 0.6);
}

/* ── 时间线清单 ── */
.kd-steps { margin: 0; padding: 0; list-style: none; }
.kd-step {
  position: relative;
  display: flex;
  gap: 12px;
  padding: 0 0 10px 0;
}
.kd-step:last-child { padding-bottom: 0; }
.kd-step-rail {
  position: relative;
  flex-shrink: 0;
  width: 14px;
  display: flex;
  justify-content: center;
  padding-top: 4px;
}
/* 竖线：最后一项不画，避免尾巴悬空 */
.kd-step:not(:last-child) .kd-step-rail::after {
  content: "";
  position: absolute;
  top: 14px;
  bottom: -10px;
  width: 1px;
  background: rgba(154, 107, 63, 0.3);
}
.kd-step-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  border: 2px solid #8a939c;
  background: #f7f3ea;
  box-sizing: border-box;
  z-index: 1;
}
.kd-step--up .kd-step-dot { border-color: #5f7d72; }
.kd-step--down .kd-step-dot { border-color: #9a6b3f; }
.kd-step--sibling .kd-step-dot { border-color: #3f5c6e; }
.kd-step--spouse .kd-step-dot { border-color: #8a4a52; }
.kd-step--edge .kd-step-dot {
  border-color: var(--gm-path, #9a6b3f);
  background: rgba(154, 107, 63, 0.9);
}
.kd-step-body {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex: 1;
  min-width: 0;
  padding-bottom: 2px;
}
.kd-step-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-ink, #3a3832);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.kd-step-sub {
  font-weight: 400;
  font-size: 12px;
  color: var(--gm-ink-muted, #7a756c);
  margin-left: 4px;
}
.kd-step-meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.kd-step-delta {
  font-size: 11px;
  padding: 1px 0;
  white-space: nowrap;
  /* 固定列宽并左对齐，让「↑ 上一代 / → 同辈 / ↓ 下一代」的箭头上下对齐 */
  min-width: 56px;
  text-align: left;
}
.kd-step-delta--up { color: #5f7d72; }
.kd-step-delta--down { color: #9a6b3f; }
.kd-step-delta--flat { color: var(--gm-ink-muted, #7a756c); }
.kd-step-gen {
  font-size: 10.5px;
  color: var(--gm-ink-muted, #7a756c);
  opacity: 0.85;
  min-width: 62px;
  text-align: right;
}

/* ── 候选与修正 ── */
.kd-candidates { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.kd-more {
  font-size: 11px;
  color: var(--gm-ink-muted, #7a756c);
  opacity: 0.85;
}
.kd-fixes { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
.kd-fix {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: 12px;
  line-height: 1.5;
  color: var(--gm-ink, #3a3832);
}
.kd-fix-num {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  font-size: 10px;
  line-height: 16px;
  text-align: center;
  background: rgba(154, 107, 63, 0.14);
  color: var(--gm-path, #9a6b3f);
  margin-top: 1px;
}
.kd-fix-text { flex: 1; min-width: 0; }
.kd-muted {
  font-size: 12px;
  color: var(--gm-ink-muted, #7a756c);
}

/* ── 原始信息 ── */
.kd-raw {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  padding-top: 12px;
  border-top: 1px dashed rgba(196, 185, 168, 0.7);
  font-size: 11px;
  color: var(--gm-ink-muted, #7a756c);
}
.kd-raw code {
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(122, 117, 108, 0.1);
  color: var(--gm-ink, #3a3832);
}
</style>
