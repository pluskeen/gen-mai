<template>
  <el-drawer
    :model-value="modelValue"
    :title="`「${treeName}」${canReview ? '变更合并' : '我的提交'}`"
    direction="rtl"
    size="560px"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <div class="crd-body">
      <!-- 说明放顶部；未发布时在此发布，不再用 drawer footer -->
      <div v-if="!loading" class="crd-top">
        <template v-if="canReview">
          <p class="crd-rule-hint">接受会先写入本地；全部提交处理完后才能发布</p>
          <p class="crd-rule-hint">同作者按时间依次合并</p>
          <p v-if="previewActive" class="crd-preview-hint">
            预览中 · 未写入正式流程
            <el-button size="small" text @click="stopPreview">取消预览</el-button>
          </p>
        </template>
        <p v-else class="crd-rule-hint">
          提交后由拥有者合并，通过后才会进入正式版
        </p>
        <div v-if="hasUnpublished" class="crd-publish-bar">
          <template v-if="needsRecord">
            <span class="crd-publish-hint">
              已发布到云端，{{ unpublishedCount }} 条待确认接受
            </span>
            <el-button
              type="primary"
              size="small"
              :loading="busy"
              :disabled="!canRecordNow"
              @click="publishNow"
            >
              确认接受
            </el-button>
          </template>
          <template v-else>
            <span class="crd-publish-hint">
              已写入本地 {{ unpublishedCount }} 条，尚未发布到云端
              <template v-if="!canPublishNow"> · 请先处理完所有提交</template>
            </span>
            <el-button size="small" :disabled="busy" @click="discard">撤回写入</el-button>
            <el-button
              type="primary"
              size="small"
              :loading="busy"
              :disabled="!canPublishNow"
              @click="publishNow"
            >
              立即发布
            </el-button>
          </template>
        </div>
      </div>

      <div v-if="loading" class="crd-muted">加载中…</div>

      <div v-else-if="!groups.length" class="crd-empty">
        <p>{{ canReview ? '暂无待合并的变更' : '还没有提交过变更' }}</p>
      </div>

      <template v-else>
        <!-- 按协作者分组；组内按提交时间正序。editor 只有自己，不显示组头 -->
        <section v-for="group in groups" :key="group.authorId ?? 'mine'" class="crd-group">
          <div v-if="canReview" class="crd-group-head">
            <span class="crd-author">{{ group.authorName }}</span>
            <span v-if="group.authorActive === false" class="crd-author-gone">已离开</span>
            <span class="crd-group-meta">{{ group.submissions.length }} 次提交</span>
          </div>

          <article
            v-for="sub in group.submissions"
            :key="sub.id"
            class="crd-sub"
            :class="{
              'crd-sub--locked': canReview && isOpenSub(sub) && !canAct(group, sub),
              'is-previewing': previewingId === sub.id,
            }"
          >
            <header class="crd-sub-head">
              <time class="crd-time" :datetime="sub.createdAt">{{ formatTime(sub.createdAt) }}</time>
              <span class="crd-sep">·</span>
              <span class="crd-count">{{ sub.counts.total }} 条</span>
              <span class="crd-sep">·</span>
              <span class="crd-pill" :class="`crd-pill--${statusTone(sub)}`">
                {{ statusText(sub) }}
              </span>
            </header>

            <p class="crd-counts">{{ countsLine(sub) }}</p>

            <ul class="crd-items">
              <li
                v-for="item in sub.items"
                :key="item.id"
                class="crd-item"
                :class="[`crd-item--${itemTone(item.kind)}`, { 'is-settled': !isOpen(item) }]"
              >
                <div class="crd-item-main">
                  <button
                    v-if="canExpand(item)"
                    class="crd-item-text"
                    type="button"
                    @click="toggleExpand(item.id)"
                  >
                    {{ describe(item) }}
                  </button>
                  <span v-else class="crd-item-text is-static">{{ describe(item) }}</span>
                  <div v-if="canExpand(item) && expanded[item.id]" class="crd-item-detail">
                    <template v-for="rows in [detailRows(item)]" :key="item.id">
                      <div v-for="row in rows" :key="row.field" class="crd-detail-row">
                        <span class="crd-detail-k">{{ row.label }}</span>
                        <span class="crd-detail-before">{{ row.before }}</span>
                        <span class="crd-arrow">→</span>
                        <span class="crd-detail-after">{{ row.after }}</span>
                      </div>
                      <p v-if="!rows.length" class="crd-detail-empty">无字段明细</p>
                    </template>
                  </div>
                  <p v-if="item.status === 'conflict'" class="crd-conflict">正式版已改动</p>
                  <p v-else-if="item.status === 'rejected' && item.resolveNote" class="crd-note">
                    拒绝原因：{{ item.resolveNote }}
                  </p>
                </div>

                <span v-if="!isOpen(item)" class="crd-item-status" :class="`is-${item.status}`">
                  {{ itemStatusText(item.status) }}
                </span>
              </li>
            </ul>

            <p v-if="closureHint(sub)" class="crd-closure">{{ closureHint(sub) }}</p>

            <!-- 整包操作：不可勾选单条；同作者须先处理更早的提交 -->
            <footer v-if="canReview && isOpenSub(sub)" class="crd-sub-actions">
              <template v-if="isLocalPending(sub)">
                <span class="crd-picked">已写入本地，待发布</span>
              </template>
              <template v-else-if="!canAct(group, sub)">
                <span class="crd-picked">需先合并该协作者更早的提交</span>
              </template>
              <template v-else>
                <span class="crd-picked">整包 {{ openItems(sub).length }} 条</span>
                <el-button
                  size="small"
                  :disabled="busy || !canPreview(sub)"
                  :loading="previewBusy && previewingId === sub.id"
                  :title="previewBlockedReason(sub)"
                  @click="togglePreview(sub)"
                >
                  {{ previewingId === sub.id ? '取消预览' : '预览' }}
                </el-button>
                <el-button
                  size="small"
                  type="primary"
                  :disabled="busy"
                  :loading="busy"
                  @click="handleAcceptAll(sub)"
                >
                  接受
                </el-button>
                <el-button
                  size="small"
                  :disabled="busy"
                  @click="handleRejectAll(sub)"
                >
                  拒绝
                </el-button>
              </template>
            </footer>
          </article>
        </section>
      </template>
    </div>

    <!-- 拒绝确认：整包；理由可选，对方可见 -->
    <el-dialog
      v-model="rejectVisible"
      title="拒绝"
      width="420px"
      align-center
      append-to-body
    >
      <p class="crd-confirm-line">将拒绝本包全部 {{ rejectCount }} 条变更</p>
      <el-input
        v-model="rejectNote"
        type="textarea"
        :rows="2"
        maxlength="100"
        placeholder="拒绝原因（可选，对方可见）"
      />
      <template #footer>
        <el-button @click="rejectVisible = false">取消</el-button>
        <el-button type="danger" :loading="busy" @click="confirmReject">拒绝</el-button>
      </template>
    </el-dialog>

    <!-- 危险确认：整包写入；含删除时列出数量与红字 -->
    <el-dialog
      v-model="confirmVisible"
      title="写入本地"
      width="420px"
      align-center
      append-to-body
    >
      <p class="crd-confirm-line">将把本次提交全部 {{ confirmCount }} 条变更写入本地</p>
      <p v-if="confirmDanger" class="crd-confirm-danger">{{ confirmDanger }}</p>
      <template #footer>
        <el-button @click="confirmVisible = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="confirmAccept">写入本地</el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { useChangePreview } from '../../composables/useChangePreview'
import { useChangeReview } from '../../composables/useChangeReview'
import { planClosure } from '../../services/changeApply'
import {
  canMergeSubmission,
  formatSubmissionTime,
  isOpenItem,
  isOpenSubmission,
} from '../../services/changeReviewOrder'
import {
  buildMemberMap,
  canExpandItem,
  describeItem,
  itemDetailRows,
  itemTone,
  summarizeCounts,
} from '../../services/changeSummary'
import { useTreeStore } from '../../stores/treeStore'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeId: { type: String, default: '' },
  treeName: { type: String, default: '当前族谱' },
  /** 发布本机正式树：(treeId) => Promise<{updatedAt} | null>（由 Home 传入，避免第二个 useCloudSync 实例） */
  publish: { type: Function, required: true },
})
const emit = defineEmits(['update:modelValue', 'reviewed', 'previewed'])

const treeStore = useTreeStore()
const review = useChangeReview(() => props.treeId)
const preview = useChangePreview(review, () => props.treeId)

/** 预览态（§8.3.1）：按钮文案、顶栏提示、与接受/拒绝的互斥 */
const previewActive = computed(() => preview.active.value)
const previewingId = computed(() => preview.submissionId.value)
const previewBusy = ref(false)

const groups = computed(() => review.groups.value)
const canReview = computed(() => review.canReview.value)
const loading = computed(() => review.loading.value)
const busy = ref(false)

/** item.id -> 是否展开明细 */
const expanded = reactive({})

const hasUnpublished = computed(() => review.hasUnpublished.value)
const unpublishedCount = computed(() => review.unpublishedCount.value)
const needsRecord = computed(() => review.needsRecord.value)
const canPublishNow = computed(() => review.canPublishNow.value)
const canRecordNow = computed(() => review.canRecordNow.value)

const confirmVisible = ref(false)
const confirmCount = ref(0)
const confirmDanger = ref('')
let pendingConfirm = null

const rejectVisible = ref(false)
const rejectCount = ref(0)
const rejectNote = ref('')
let pendingReject = null

const memberMap = computed(() => {
  const items = groups.value.flatMap(g => g.submissions.flatMap(s => s.items))
  const hints = []
  for (const it of items) {
    if (it.targetMemberId != null) {
      hints.push({ id: it.targetMemberId, name: it.before?.name || it.after?.name })
    }
    for (const side of [it.before, it.after]) {
      if (!side || typeof side !== 'object') continue
      if (side.memberId != null) hints.push({ id: side.memberId })
      if (side.relatedId != null) hints.push({ id: side.relatedId })
    }
  }
  return buildMemberMap(treeStore.members, hints)
})

function describe(item) {
  return describeItem(item, memberMap.value)
}

function canExpand(item) {
  return canExpandItem(item)
}

function isOpen(item) {
  return isOpenItem(item)
}

function isOpenSub(sub) {
  return isOpenSubmission(sub)
}

function openItems(sub) {
  return (sub.items ?? []).filter(isOpen)
}

function canAct(group, sub) {
  return canMergeSubmission(group.submissions, sub.id)
}

function isLocalPending(sub) {
  return review.pendingResolutions.value.some(e => e.submissionId === sub.id)
}

/**
 * 能否预览：与接受同口径（可操作 + 无待发布写入），
 * 具体门槛由 useChangePreview.start → planSelection 复核。
 */
function canPreview(sub) {
  if (!canReview.value || !isOpenSub(sub)) return false
  if (review.hasUnpublished.value || review.needsRecord.value) return false
  if (previewingId.value && previewingId.value !== sub.id) return false
  return true
}

/** §8.1：禁用要给一行原因，而不是把按钮藏起来 */
function previewBlockedReason(sub) {
  if (canPreview(sub) || previewingId.value === sub.id) return ''
  if (review.needsRecord.value) return '需先点「确认接受」，再预览其它提交'
  if (review.hasUnpublished.value) return '需先发布已写入的变更，再预览其它提交'
  if (previewingId.value && previewingId.value !== sub.id) return '正在预览其它提交，先取消预览'
  return '当前不可预览'
}

async function togglePreview(sub) {
  if (previewingId.value === sub.id) {
    stopPreview()
    return
  }
  previewBusy.value = true
  try {
    const result = await preview.start({ submissionId: sub.id, items: sub.items })
    if (!result.ok) {
      ElMessage.warning(result.reason ?? '无法预览本次提交')
      return
    }
    ElMessage.success('预览中，变更处使用虚线显示')
    emit('previewed')
  } finally {
    previewBusy.value = false
  }
}

function stopPreview() {
  if (!preview.active.value) return
  preview.stop()
  emit('previewed')
}

function toggleExpand(itemId) {
  expanded[itemId] = !expanded[itemId]
}

function statusTone(sub) {
  if (sub.counts.conflict > 0) return 'warn'
  if (sub.status === 'pending') return 'pending'
  if (sub.status === 'accepted') return 'ok'
  if (sub.status === 'rejected') return 'muted'
  if (sub.status === 'withdrawn') return 'muted'
  return 'muted'
}

function statusText(sub) {
  if (sub.counts.conflict > 0) return `需处理 ${sub.counts.conflict}`
  if (sub.status === 'pending') return '待审'
  if (sub.status === 'accepted') return '已接受'
  if (sub.status === 'rejected') return '已拒绝'
  if (sub.status === 'withdrawn') return '已撤回'
  return sub.status
}

function itemStatusText(status) {
  if (status === 'accepted') return '已接受'
  if (status === 'rejected') return '已拒绝'
  if (status === 'conflict') return '需处理'
  return ''
}

function countsLine(sub) {
  const counts = summarizeCounts(sub.items)
  const parts = []
  if (counts.add) parts.push(`新增 ${counts.add} 人`)
  if (counts.update) parts.push(`修改 ${counts.update} 人`)
  if (counts.delete) parts.push(`删除 ${counts.delete} 人`)
  if (counts.relation) parts.push(`关系 ${counts.relation} 条`)
  return parts.join(' · ') || '无条目'
}

function detailRows(item) {
  return itemDetailRows(item, memberMap.value)
}

function findGroup(sub) {
  return groups.value.find(g => g.submissions.some(s => s.id === sub.id))
}

/** 依赖闭包提示：整包接受删除成员时会连带哪些关系 */
function closureHint(sub) {
  const group = findGroup(sub)
  if (!canReview.value || !group || !isOpenSub(sub) || !canAct(group, sub) || isLocalPending(sub)) {
    return ''
  }
  const ids = openItems(sub).map(it => it.id)
  if (!ids.length) return ''
  const { implied } = planClosure({
    items: sub.items,
    selectedIds: ids,
    graph: { members: treeStore.members, relationships: treeStore.relationships },
  })
  if (!implied.length) return ''
  return `接受整包时将一并删除 ${implied.length} 条关系`
}

async function refresh() {
  await review.refresh()
}

watch(
  () => props.modelValue,
  visible => {
    if (visible) refresh()
  },
)

onUnmounted(() => {
  // 只清理面板本地状态；预览属于画布（可能继续显示在状态条上），
  // 由切换激活树 / 离开编辑页统一还原，见 useChangePreview 与 Home.onBeforeUnmount。
})

function makeValidator() {
  return () => ({ errors: [] })
}

async function runAccept(sub) {
  const ids = openItems(sub).map(it => it.id)
  if (!ids.length) return
  // 预览图不能当正式 before：先还原再走两段式写入
  preview.stopBeforeFormal()
  const items = sub.items
  const deleteCount = items.filter(it => ids.includes(it.id) && it.kind === 'member_delete').length
  const relationDeletes = items.filter(it => ids.includes(it.id) && it.kind === 'relation_delete').length

  pendingConfirm = { sub, ids }
  confirmCount.value = ids.length
  confirmDanger.value = deleteCount
    ? `其中删除成员 ${deleteCount} 人${relationDeletes ? `、${relationDeletes} 条关系` : ''}。`
    : ''
  confirmVisible.value = true
}

async function confirmAccept() {
  if (!pendingConfirm) return
  const { sub, ids } = pendingConfirm
  busy.value = true
  try {
    const result = await review.applySelection({
      submissionId: sub.id,
      items: sub.items,
      selectedIds: ids,
      validate: makeValidator(),
    })
    if (!result.ok) {
      ElMessage.warning(result.reason ?? '未能写入整包变更')
      return
    }
    confirmVisible.value = false
    pendingConfirm = null
    ElMessage.success(`已写入 ${result.appliedIds.length} 条`)
    emit('reviewed')
    await refresh()
  } finally {
    busy.value = false
  }
}

/** 阶段二：发布本机正式树并确认接受；若已发布则只补确认 */
async function publishNow() {
  preview.stopBeforeFormal()
  busy.value = true
  try {
    const result = await review.publishPending(props.publish)
    if (!result.ok) {
      ElMessage.warning(result.reason ?? '发布未完成')
      return
    }
    ElMessage.success(`已发布到云端，${result.count} 条已记为接受`)
    emit('reviewed')
    await refresh()
  } finally {
    busy.value = false
  }
}

/** 撤回本机已写入但未发布的改动（已发布待记账时不可撤） */
async function discard() {
  preview.stopBeforeFormal()
  const result = review.discardPending()
  if (result?.ok === false) {
    ElMessage.warning(result.reason ?? '不能撤回')
    return
  }
  emit('reviewed')
  await refresh()
  ElMessage.info('已撤回本地写入')
}

function handleAcceptAll(sub) {
  runAccept(sub)
}

function handleRejectAll(sub) {
  const ids = openItems(sub)
  if (!ids.length) return
  preview.stopBeforeFormal()
  pendingReject = { sub }
  rejectCount.value = ids.length
  rejectNote.value = ''
  rejectVisible.value = true
}

async function confirmReject() {
  if (!pendingReject) return
  const { sub } = pendingReject
  const note = rejectNote.value.trim() || undefined
  busy.value = true
  try {
    const result = await review.rejectAll({ submissionId: sub.id, note })
    if (!result.ok) {
      ElMessage.warning(result.reason ?? '拒绝失败')
      return
    }
    rejectVisible.value = false
    pendingReject = null
    ElMessage.success('已拒绝整包')
    emit('reviewed')
    await refresh()
  } finally {
    busy.value = false
  }
}

function formatTime(ts) {
  return formatSubmissionTime(ts)
}
</script>

<style scoped>
.crd-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 0 4px;
}

.crd-muted,
.crd-empty {
  font-size: 12px;
  color: var(--gm-text-muted);
}
.crd-empty {
  padding: 40px 0;
  text-align: center;
  font-size: 13px;
}

.crd-top {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.crd-rule-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--gm-text-muted);
}
.crd-publish-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(192, 117, 46, 0.08);
  border: 1px solid rgba(192, 117, 46, 0.22);
}
.crd-publish-hint {
  font-size: 12px;
  line-height: 1.5;
  color: var(--gm-text-primary);
  margin-right: auto;
}

/* 预览中提示（§8.3.1）：虚线边 + 预览色，读作「临时、非正式」 */
.crd-preview-hint {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 5px 10px;
  border: 1px dashed var(--gm-preview, #6f8f78);
  border-radius: 8px;
  background: rgba(111, 143, 120, 0.07);
  font-size: 12px;
  line-height: 1.5;
  color: var(--gm-text-primary);
}
.crd-preview-hint .el-button {
  margin-left: auto;
}

/* 包行在预览中：虚线勾边，与「已写入本地」的实线区分开 */
.crd-sub.is-previewing {
  border-style: dashed;
  border-color: var(--gm-preview, #6f8f78);
  background: rgba(111, 143, 120, 0.05);
}

.crd-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.crd-group-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  padding-bottom: 4px;
  border-bottom: 1px solid rgba(200, 196, 188, 0.5);
}
.crd-author {
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-ink, #3a3832);
  word-break: break-all;
}
.crd-group-meta {
  font-size: 11px;
  color: var(--gm-text-muted);
  flex-shrink: 0;
}

/* 已离开的编辑者：中性灰调，避免被误读成「冲突/危险」 */
.crd-author-gone {
  font-size: 10px;
  line-height: 1.6;
  padding: 0 5px;
  border-radius: 5px;
  color: #8a8479;
  background: rgba(138, 132, 121, 0.12);
  /* 作者名与元信息之间不需要额外间隙，去掉 baseline 偏移 */
  align-self: center;
}

.crd-sub {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid rgba(200, 196, 188, 0.55);
  background: rgba(255, 255, 255, 0.5);
}
.crd-sub--locked {
  opacity: 0.72;
}
.crd-sub-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.crd-time {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--gm-text-primary);
  font-weight: 600;
}
.crd-sep  { color: #c4b9a8; font-size: 11px; }
.crd-count { font-size: 11px; color: var(--gm-text-muted); }

.crd-pill {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 8px;
  border: 1px solid transparent;
}
.crd-pill--pending { color: #3f5c6e; background: rgba(63, 92, 110, 0.1); border-color: rgba(63, 92, 110, 0.25); }
.crd-pill--warn    { color: #c0752e; background: rgba(192, 117, 46, 0.12); border-color: rgba(192, 117, 46, 0.28); }
.crd-pill--ok      { color: #4a7c57; background: rgba(74, 124, 87, 0.1); border-color: rgba(74, 124, 87, 0.25); }
.crd-pill--muted   { color: #8a8479; background: rgba(138, 132, 121, 0.1); border-color: rgba(138, 132, 121, 0.22); }
.crd-counts {
  margin: 0;
  font-size: 11px;
  color: var(--gm-text-muted);
}

.crd-items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 340px;
  overflow-y: auto;
}

.crd-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(245, 243, 238, 0.55);
  border: 1px solid rgba(200, 196, 188, 0.35);
}
.crd-item.is-settled { opacity: 0.6; }

/* 左侧色条承载语义 */
.crd-item--add    { border-left: 3px solid #4a7c57; }
.crd-item--update { border-left: 3px solid #3f5c6e; }
.crd-item--danger { border-left: 3px solid #a63d32; }

.crd-item-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.crd-item-text {
  background: none;
  border: none;
  padding: 0;
  text-align: left;
  font-size: 12px;
  line-height: 1.5;
  color: var(--gm-text-primary);
  cursor: pointer;
  word-break: break-word;
  font-family: inherit;
}
.crd-item-text.is-static {
  cursor: default;
  display: block;
}
.crd-item--danger .crd-item-text { color: #a63d32; }
.crd-detail-empty {
  margin: 0;
  font-size: 11px;
  color: var(--gm-text-muted);
}

.crd-item-detail {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.7);
}
.crd-detail-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 11px;
  line-height: 1.45;
}
/* 固定标签宽：最长「农历出生日期」六字不换行，后面的值左缘对齐 */
.crd-detail-k {
  width: 6em;
  flex-shrink: 0;
  white-space: nowrap;
  color: var(--gm-text-muted);
}
.crd-detail-before { color: #8a8479; text-decoration: line-through; }
.crd-arrow { color: #c4b9a8; flex-shrink: 0; }
.crd-detail-after { color: var(--gm-text-primary); min-width: 0; word-break: break-word; }

.crd-conflict {
  margin: 0;
  font-size: 11px;
  color: #c0752e;
}

.crd-note {
  margin: 0;
  font-size: 11px;
  color: var(--gm-text-muted);
  line-height: 1.5;
}

.crd-item-status {
  font-size: 10px;
  flex-shrink: 0;
  padding: 1px 5px;
  border-radius: 6px;
}
.crd-item-status.is-accepted { color: #4a7c57; background: rgba(74, 124, 87, 0.1); }
.crd-item-status.is-rejected { color: #8a8479; background: rgba(138, 132, 121, 0.1); }
.crd-item-status.is-conflict { color: #c0752e; background: rgba(192, 117, 46, 0.12); }

.crd-closure {
  margin: 0;
  font-size: 11px;
  color: #c0752e;
  padding: 5px 8px;
  border-radius: 6px;
  background: rgba(192, 117, 46, 0.08);
}

.crd-sub-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(200, 196, 188, 0.5);
  flex-wrap: wrap;
}

.crd-picked {
  font-size: 11px;
  color: var(--gm-text-muted);
  margin-right: auto;
}

.crd-confirm-line {
  margin: 0 0 6px;
  font-size: 13px;
  color: var(--gm-text-primary);
}
.crd-confirm-danger {
  margin: 0;
  font-size: 12px;
  color: #c0392b;
  line-height: 1.5;
}

</style>
