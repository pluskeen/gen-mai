<template>
  <el-dialog
    :model-value="modelValue"
    :title="`「${treeName}」先合并再提交`"
    width="620px"
    align-center
    :close-on-click-modal="false"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <div class="cmd-body">
      <!-- 三步固定，不合并、不跳过 -->
      <div class="cmd-steps">
        <span
          v-for="(step, i) in STEPS"
          :key="step.key"
          class="cmd-step"
          :class="{ 'is-active': stepIndex === i, 'is-done': stepIndex > i }"
        >
          {{ i + 1 }}. {{ step.label }}
        </span>
      </div>

      <div v-if="loading" class="cmd-muted">正在读取云端版本…</div>

      <template v-else>
        <!-- 步骤 1：云端改了什么 -->
        <section v-if="stepIndex === 0" class="cmd-section">
          <p class="cmd-head">{{ plan.cloudItems.length ? '云端有这些改动' : '云端没有新改动' }}</p>
          <ul v-if="plan.cloudItems.length" class="cmd-list">
            <li
              v-for="(line, i) in cloudLines"
              :key="`c${i}`"
              class="cmd-item"
              :class="`cmd-item--${line.tone}`"
            >
              <span class="cmd-bar"></span>
              <span class="cmd-text">{{ line.text }}</span>
            </li>
          </ul>
        </section>

        <!-- 步骤 2：你的未交改动 -->
        <section v-else-if="stepIndex === 1" class="cmd-section">
          <p class="cmd-head">{{ plan.myItems.length ? '你有这些未交改动' : '你没有未交改动' }}</p>
          <ul v-if="plan.myItems.length" class="cmd-list">
            <li
              v-for="(line, i) in myLines"
              :key="`m${i}`"
              class="cmd-item"
              :class="`cmd-item--${line.tone}`"
            >
              <span class="cmd-bar"></span>
              <span class="cmd-text">{{ line.text }}</span>
            </li>
          </ul>
        </section>

        <!-- 步骤 3：逐条决定 -->
        <section v-else class="cmd-section">
          <template v-if="plan.conflicts.length">
            <p class="cmd-head">
              有 {{ plan.conflicts.length }} 处同时改动，请逐条决定
            </p>
            <ul class="cmd-list">
              <li
                v-for="(item, i) in plan.conflicts"
                :key="`k${i}`"
                class="cmd-conflict"
              >
                <div class="cmd-conflict-main">
                  <span class="cmd-conflict-tag">需处理</span>
                  <span class="cmd-text">{{ conflictText(item) }}</span>
                </div>
                <el-radio-group v-model="decisions[decisionKey(item)]" size="small">
                  <el-radio-button :value="'cloud'">采用云端</el-radio-button>
                  <el-radio-button :value="'mine'">保留我的</el-radio-button>
                </el-radio-group>
              </li>
            </ul>
          </template>
          <p v-else class="cmd-muted">没有需要逐条决定的地方，直接完成合并即可。</p>

          <p v-if="allDecided" class="cmd-ok">全部处理完，可以完成合并。</p>
          <p v-else class="cmd-muted">还有 {{ undecidedCount }} 处未决定。</p>
        </section>
      </template>
    </div>

    <template #footer>
      <el-button v-if="stepIndex > 0" @click="stepIndex -= 1">上一步</el-button>
      <el-button
        v-if="stepIndex < STEPS.length - 1"
        type="primary"
        :disabled="loading"
        @click="stepIndex += 1"
      >
        下一步
      </el-button>
      <el-button v-else type="primary" :disabled="!allDecided || applying" :loading="applying" @click="finish">
        完成合并
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { buildMergedGraph, buildMergePlan, itemAnchor } from '../../services/changeMerge'
import { getSubmittedBase } from '../../services/changeBase'
import { describeItem, buildMemberMap, buildRelationMap } from '../../services/changeSummary'
import { itemTone } from '../../services/changeSummary'
import { pullTree, setLocalCloudTs } from '../../services/syncService'
import { dropLocalReviewDecisions } from '../../services/localReviewDecisions'
import { useChangeReviewStore } from '../../stores/changeReviewStore'
import { useTreeStore } from '../../stores/treeStore'

const STEPS = [
  { key: 'cloud', label: '云端改了什么' },
  { key: 'mine', label: '你的未交改动' },
  { key: 'decide', label: '逐条决定' },
]

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeId: { type: String, default: '' },
  treeName: { type: String, default: '当前族谱' },
})
const emit = defineEmits(['update:modelValue', 'merged'])

const treeStore = useTreeStore()
const changeReviewStore = useChangeReviewStore()

/**
 * 三方合并直接读写画布内存，而画布只装得下激活树（§4.7）。
 * 抽屉开着时切了树，就不能再拿这份内存当 treeId 的本地图。
 */
function canvasIsThisTree() {
  return Boolean(props.treeId) && treeStore.loadedTreeId === props.treeId
}

const stepIndex = ref(0)
const loading = ref(false)
const applying = ref(false)
const plan = ref({ cloudItems: [], myItems: [], conflicts: [], autoKeep: [], cloudOnly: [] })
const cloudGraph = ref(null)
const decisions = ref({})

function decisionKey(item) {
  return itemAnchor(item)
}

function localGraph() {
  return {
    members:       treeStore.members,
    relationships: treeStore.relationships,
    titleAliases:  treeStore.titleAliases,
  }
}

const memberMap = computed(() => buildMemberMap(
  treeStore.members,
  cloudGraph.value?.members,
  (plan.value.myItems ?? []).map(it => it.after).filter(Boolean),
))

const relationMap = computed(() => buildRelationMap(
  treeStore.relationships,
  cloudGraph.value?.relationships,
))

function toLine(item) {
  return { tone: itemTone(item.kind), text: describeItem(item, memberMap.value, relationMap.value) }
}

const cloudLines = computed(() => plan.value.cloudItems.map(toLine))
const myLines = computed(() => plan.value.myItems.map(toLine))

function conflictText(item) {
  return describeItem(item, memberMap.value, relationMap.value)
}

const undecidedCount = computed(
  () => plan.value.conflicts.filter(it => !decisions.value[decisionKey(it)]).length,
)
const allDecided = computed(() => undecidedCount.value === 0)

async function load() {
  if (!props.treeId) return
  if (!canvasIsThisTree()) {
    ElMessage.warning('请先切换到该族谱再合并')
    emit('update:modelValue', false)
    return
  }
  loading.value = true
  stepIndex.value = 0
  decisions.value = {}
  try {
    const base = getSubmittedBase(props.treeId)
    const cloud = await pullTree(props.treeId)
    cloudGraph.value = cloud
    plan.value = buildMergePlan({
      base: base ?? { members: [], relationships: [], titleAliases: {} },
      cloud: {
        members:       cloud.members,
        relationships: cloud.relationships,
        titleAliases:  cloud.titleAliases,
      },
      local: localGraph(),
    })
    // 无本地未交改动：无需三步确认，直接采用云端
    if (plan.value.myItems.length === 0) {
      loading.value = false
      await finish()
      return
    }
  } catch (e) {
    ElMessage.error('读取云端版本失败：' + (e?.message ?? ''))
  } finally {
    loading.value = false
  }
}

/**
 * 完成合并：以云端为底，叠加「自动保留 + 用户选择保留」的条目，
 * 写入本机并把基线整体替换为合并结果。
 *
 * 合并完成的唯一标志是本机基线等于最新正式版——这里同时调用
 * setLocalCloudTs 记下云端时间戳，之后「提交」才能通过基线校验。
 */
async function finish() {
  if (!cloudGraph.value) return
  if (!canvasIsThisTree()) {
    ElMessage.warning('请先切换到该族谱再合并')
    emit('update:modelValue', false)
    return
  }
  applying.value = true
  try {
    const keep = [
      ...plan.value.autoKeep,
      ...plan.value.conflicts.filter(it => decisions.value[decisionKey(it)] === 'mine'),
    ]
    const merged = buildMergedGraph(
      {
        members:       cloudGraph.value.members,
        relationships: cloudGraph.value.relationships,
        titleAliases:  cloudGraph.value.titleAliases,
      },
      keep,
    )

    // 程序性装载：合并结果写入本机，不等于画布编辑
    treeStore.programmaticLoad = true
    treeStore.members = merged.members
    treeStore.relationships = merged.relationships
    treeStore.titleAliases = { ...merged.titleAliases }
    treeStore.saveTree(props.treeId)
    setLocalCloudTs(props.treeId, cloudGraph.value.updatedAt)
    // 以云端为底重建本机 = 整树覆盖：本机两份清单（本不该存在，因为三方合并
    // 只服务协作者）若残留必须一起作废，保住「accepted ⟺ 内容已在正式版里」。
    dropLocalReviewDecisions(props.treeId)
    changeReviewStore.noteLocalDecisionsChanged()

    // 基线必须换成「刚合并的正式版」：否则 diff(旧基线, 新本机) 会把
    // 云端合进来的内容误判成「待提交」（实测：合并后药丸变成「N 处待提交」）。
    const cloudSnapshot = {
      members:       cloudGraph.value.members,
      relationships: cloudGraph.value.relationships,
      titleAliases:  cloudGraph.value.titleAliases,
    }
    emit('merged', {
      cloudUpdatedAt: cloudGraph.value.updatedAt,
      contentHash:    cloudGraph.value.contentHash ?? null,
      cloudGraph:     cloudSnapshot,
    })
    emit('update:modelValue', false)
  } catch (e) {
    ElMessage.error('合并失败：' + (e?.message ?? ''))
  } finally {
    applying.value = false
  }
}

watch(
  () => props.modelValue,
  visible => {
    if (visible) load()
  },
)
</script>

<style scoped>
.cmd-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 200px;
}

.cmd-steps {
  display: flex;
  gap: 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(200, 196, 188, 0.5);
}

.cmd-step {
  font-size: 12px;
  color: var(--gm-text-muted);
}
.cmd-step.is-active { color: #3f5c6e; font-weight: 600; }
.cmd-step.is-done   { color: #4a7c57; }

.cmd-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cmd-head {
  margin: 0;
  font-size: 13px;
  color: var(--gm-text-primary);
}

.cmd-muted {
  font-size: 12px;
  color: var(--gm-text-muted);
  margin: 0;
}

.cmd-ok {
  font-size: 12px;
  color: #4a7c57;
  margin: 0;
}

.cmd-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 300px;
  overflow-y: auto;
}

.cmd-item {
  display: flex;
  gap: 8px;
  padding: 6px 10px 6px 0;
  border-radius: 6px;
  background: rgba(245, 243, 238, 0.55);
  border: 1px solid rgba(200, 196, 188, 0.4);
}

.cmd-bar {
  width: 3px;
  border-radius: 2px;
  flex-shrink: 0;
}
.cmd-item--add .cmd-bar    { background: #4a7c57; }
.cmd-item--update .cmd-bar { background: #3f5c6e; }
.cmd-item--danger .cmd-bar { background: #a63d32; }

.cmd-text {
  font-size: 12px;
  line-height: 1.5;
  color: var(--gm-text-primary);
  word-break: break-word;
}
.cmd-item--danger .cmd-text { color: #a63d32; }

.cmd-conflict {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 7px;
  background: rgba(192, 117, 46, 0.06);
  border: 1px solid rgba(192, 117, 46, 0.3);
}

.cmd-conflict-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.cmd-conflict-tag {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 8px;
  flex-shrink: 0;
  color: #c0752e;
  background: rgba(192, 117, 46, 0.12);
  border: 1px solid rgba(192, 117, 46, 0.28);
}
</style>
