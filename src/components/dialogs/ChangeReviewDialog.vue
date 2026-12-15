<template>
  <el-drawer
    :model-value="modelValue"
    :title="`「${treeName}」${canReview ? '变更审合' : '我的提交'}`"
    direction="rtl"
    size="560px"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <div class="crd-body">
      <div v-if="loading" class="crd-muted">加载中…</div>

      <div v-else-if="!groups.length" class="crd-empty">
        <p>{{ canReview ? '暂无待审合的变更' : '还没有提交过变更' }}</p>
      </div>

      <template v-else>
        <!-- 按协作者分组：不同人的提交不糅合（§9.4）。editor 只有自己，不显示组头 -->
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
          >
            <header class="crd-sub-head">
              <span class="crd-time">{{ formatTime(sub.createdAt) }}</span>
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
                <el-checkbox
                  v-if="isOpen(item) && canReview"
                  :model-value="selected[item.id] ?? false"
                  @update:model-value="(v) => toggle(item, v)"
                />
                <span v-else class="crd-item-placeholder"></span>

                <div class="crd-item-main">
                  <button class="crd-item-text" @click="toggleExpand(item.id)">
                    {{ describe(item) }}
                  </button>
                  <div v-if="expanded[item.id]" class="crd-item-detail">
                    <div v-for="row in detailRows(item)" :key="row.field" class="crd-detail-row">
                      <span class="crd-detail-k">{{ row.label }}</span>
                      <span class="crd-detail-before">{{ row.before }}</span>
                      <span class="crd-arrow">→</span>
                      <span class="crd-detail-after">{{ row.after }}</span>
                    </div>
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

            <!-- 依赖闭包提示：勾选删除成员时出现 -->
            <p v-if="closureHint(sub)" class="crd-closure">{{ closureHint(sub) }}</p>

            <!-- 底部操作条：作用于本包的待处理条目。editor 只读，不显示 -->
            <footer v-if="canReview" class="crd-sub-actions">
              <span class="crd-picked">已选 {{ pickedCount(sub) }} 条</span>
              <el-button
                size="small"
                :disabled="pickedCount(sub) === 0 || busy"
                :loading="busy"
                @click="handleAcceptPicked(sub)"
              >
                接受所选 {{ pickedCount(sub) }} 条
              </el-button>
              <el-button
                size="small"
                :disabled="pickedCount(sub) === 0 || busy"
                @click="handleRejectPicked(sub)"
              >
                拒绝所选
              </el-button>
              <el-button
                v-if="openItems(sub).length > 0"
                size="small"
                type="primary"
                :disabled="busy"
                @click="handleAcceptAll(sub)"
              >
                全部接受
              </el-button>
            </footer>
          </article>
        </section>
      </template>
    </div>

    <!-- 常驻发布条：接受只改本机，必须再发布才生效（§9.4 关键） -->
    <template #footer>
      <div class="crd-footer">
        <template v-if="hasUnpublished">
          <span class="crd-footer-hint">已写入本机 {{ unpublishedCount }} 条，尚未发布到云端</span>
          <el-button size="small" :disabled="busy" @click="discard">撤回写入</el-button>
          <el-button type="primary" size="small" :loading="busy" @click="publishNow">
            立即发布
          </el-button>
        </template>
        <template v-else-if="canReview">
          <span class="crd-footer-hint">接受变更会先写入本机，确认无误后再发布</span>
          <el-button size="small" @click="emit('update:modelValue', false)">关闭</el-button>
        </template>
        <template v-else>
          <span class="crd-footer-hint">提交后由维护人审合，通过后才会进入正式版</span>
          <el-button size="small" @click="emit('update:modelValue', false)">关闭</el-button>
        </template>
      </div>
    </template>

    <!-- 拒绝确认：理由可选，对方可见（§9.5） -->
    <el-dialog
      v-model="rejectVisible"
      title="拒绝变更"
      width="420px"
      align-center
      append-to-body
    >
      <p class="crd-confirm-line">将拒绝 {{ rejectCount }} 条变更</p>
      <el-input
        v-model="rejectNote"
        type="textarea"
        :rows="2"
        maxlength="100"
        placeholder="拒绝原因（可选，对方可见）"
      />
      <template #footer>
        <el-button @click="rejectVisible = false">取消</el-button>
        <el-button type="danger" :loading="busy" @click="confirmReject">拒绝 {{ rejectCount }} 条</el-button>
      </template>
    </el-dialog>

    <!-- 危险确认：含删除时列出数量与红字（§9.4） -->
    <el-dialog
      v-model="confirmVisible"
      title="写入本机"
      width="420px"
      align-center
      append-to-body
    >
      <p class="crd-confirm-line">将把 {{ confirmCount }} 条变更写入本机</p>
      <p v-if="confirmDanger" class="crd-confirm-danger">{{ confirmDanger }}</p>
      <template #footer>
        <el-button @click="confirmVisible = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="confirmAccept">写入 {{ confirmCount }} 条</el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed, reactive, ref, watch } from 'vue'
import { useChangeReview } from '../../composables/useChangeReview'
import { planClosure } from '../../services/changeApply'
import { buildMemberMap, describeItem, itemTone, summarizeCounts } from '../../services/changeSummary'
import { useTreeStore } from '../../stores/treeStore'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeId: { type: String, default: '' },
  treeName: { type: String, default: '当前族谱' },
  /** 发布本机正式树：(treeId) => Promise<{updatedAt} | null>（由 Home 传入，避免第二个 useCloudSync 实例） */
  publish: { type: Function, required: true },
})
const emit = defineEmits(['update:modelValue', 'reviewed'])

const treeStore = useTreeStore()
const review = useChangeReview(() => props.treeId)

const groups = computed(() => review.groups.value)
const canReview = computed(() => review.canReview.value)
const loading = computed(() => review.loading.value)
const busy = ref(false)

/** item.id -> 是否勾选 */
const selected = reactive({})
/** item.id -> 是否展开明细 */
const expanded = reactive({})

const hasUnpublished = computed(() => review.hasUnpublished.value)
const unpublishedCount = computed(() => review.unpublishedCount.value)

const confirmVisible = ref(false)
const confirmCount = ref(0)
const confirmDanger = ref('')
let pendingConfirm = null

const rejectVisible = ref(false)
const rejectCount = ref(0)
const rejectNote = ref('')
let pendingReject = null

const memberMap = computed(() => buildMemberMap(
  treeStore.members,
  groups.value.flatMap(g => g.submissions.flatMap(s => s.items))
    .map(it => ({ id: it.targetMemberId, name: it.before?.name || it.after?.name }))
    .filter(m => m.id !== undefined && m.id !== null),
))

function describe(item) {
  return describeItem(item, memberMap.value)
}

function isOpen(item) {
  return item.status === 'pending' || item.status === 'conflict'
}

function openItems(sub) {
  return sub.items.filter(isOpen)
}

function pickedCount(sub) {
  return sub.items.filter(it => isOpen(it) && selected[it.id]).length
}

function toggle(item, value) {
  selected[item.id] = Boolean(value)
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
  return 'partial'
}

function statusText(sub) {
  if (sub.counts.conflict > 0) return `需处理 ${sub.counts.conflict}`
  if (sub.status === 'pending') return '待审'
  if (sub.status === 'partial') return '部分处理'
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

const FIELD_LABELS = {
  name: '姓名', gender: '性别', birthDate: '出生日期', deathDate: '去世日期',
  birthDateLunar: '农历出生', deathDateLunar: '农历去世', isDeceased: '是否去世',
  avatar: '头像', phones: '手机号', notes: '备注', isSpouseMember: '配偶标记',
  attrs: '附加信息', relationType: '关系类型', memberId: '成员', relatedId: '关联成员',
  code: '称谓', value: '别名',
}

function renderValue(value) {
  if (value === null || value === undefined || value === '') return '（空）'
  if (Array.isArray(value)) return value.length ? value.join('、') : '（空）'
  if (typeof value === 'object') return JSON.stringify(value)
  if (typeof value === 'boolean') return value ? '是' : '否'
  return String(value)
}

function detailRows(item) {
  const before = item.before ?? {}
  const after = item.after ?? {}
  const fields = new Set([...Object.keys(before), ...Object.keys(after)])
  const rows = []
  for (const field of fields) {
    if (field === 'id') continue
    rows.push({
      field,
      label: FIELD_LABELS[field] ?? field,
      before: renderValue(before[field]),
      after: renderValue(after[field]),
    })
  }
  return rows
}

/** 依赖闭包提示：勾选的删除成员会连带哪些关系 */
function closureHint(sub) {
  const ids = sub.items.filter(it => isOpen(it) && selected[it.id]).map(it => it.id)
  if (!ids.length) return ''
  const { implied } = planClosure({
    items: sub.items,
    selectedIds: ids,
    graph: { members: treeStore.members, relationships: treeStore.relationships },
  })
  if (!implied.length) return ''
  return `将一并接受 ${implied.length} 条关系删除`
}

async function refresh() {
  await review.refresh()
  Object.keys(selected).forEach(key => delete selected[key])
}

watch(
  () => props.modelValue,
  visible => {
    if (visible) refresh()
  },
)

function makeValidator() {
  return () => ({ errors: [] })
}

async function runAccept(sub, ids) {
  if (!ids.length) return
  const items = sub.items
  const hasDelete = items.some(it => ids.includes(it.id) && it.kind === 'member_delete')
  const relationDeletes = items.filter(it => ids.includes(it.id) && it.kind === 'relation_delete').length

  pendingConfirm = { sub, ids }
  confirmCount.value = ids.length
  confirmDanger.value = hasDelete
    ? `其中删除成员 ${items.filter(it => ids.includes(it.id) && it.kind === 'member_delete').length} 人${relationDeletes ? `、${relationDeletes} 条关系` : ''}，删除后无法撤销。`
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
      ElMessage.warning(result.reason ?? '未能写入所选变更')
      return
    }
    confirmVisible.value = false
    pendingConfirm = null
    ElMessage.success(`已写入本机 ${result.appliedIds.length} 条，请点「立即发布」`)
    emit('reviewed', { unpublished: true })
    await refresh()
  } finally {
    busy.value = false
  }
}

/** 阶段二：发布本机正式树，成功后记账 */
async function publishNow() {
  busy.value = true
  try {
    const result = await review.publishPending(props.publish)
    if (!result.ok) {
      ElMessage.warning(result.reason ?? '发布未完成')
      return
    }
    ElMessage.success(`已发布到云端，${result.count} 条已记为接受`)
    emit('reviewed', { unpublished: false })
    await refresh()
  } finally {
    busy.value = false
  }
}

/** 撤回本机已写入但未发布的改动 */
async function discard() {
  review.discardPending()
  emit('reviewed', { unpublished: false })
  await refresh()
  ElMessage.info('已撤回本机写入')
}

function handleAcceptPicked(sub) {
  const ids = sub.items.filter(it => isOpen(it) && selected[it.id]).map(it => it.id)
  runAccept(sub, ids)
}

function handleAcceptAll(sub) {
  const ids = openItems(sub).map(it => it.id)
  runAccept(sub, ids)
}

async function handleRejectPicked(sub) {
  const ids = sub.items.filter(it => isOpen(it) && selected[it.id]).map(it => it.id)
  if (!ids.length) return
  pendingReject = { sub, ids }
  rejectCount.value = ids.length
  rejectNote.value = ''
  rejectVisible.value = true
}

async function confirmReject() {
  if (!pendingReject) return
  const { sub, ids } = pendingReject
  const note = rejectNote.value.trim() || undefined
  busy.value = true
  try {
    for (const itemId of ids) {
      await review.rejectItem({ submissionId: sub.id, itemId, note })
    }
    rejectVisible.value = false
    pendingReject = null
    ElMessage.success(`已拒绝 ${ids.length} 条`)
    emit('reviewed', { unpublished: false })
    await refresh()
  } finally {
    busy.value = false
  }
}

function formatTime(ts) {
  if (!ts) return ''
  const diff = Math.floor((Date.now() - new Date(ts)) / 1000)
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`
  return new Date(ts).toLocaleDateString('zh-CN')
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

.crd-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.crd-group-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding-bottom: 4px;
  border-bottom: 1px solid rgba(200, 196, 188, 0.5);
}
.crd-author {
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-ink, #3a3832);
}
.crd-group-meta {
  font-size: 11px;
  color: var(--gm-text-muted);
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
.crd-sub-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.crd-time { font-size: 12px; color: var(--gm-text-primary); }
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
.crd-pill--partial { color: #7a6a4e; background: rgba(154, 107, 63, 0.1); border-color: rgba(154, 107, 63, 0.25); }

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
  gap: 6px;
  /* 左侧色条占 3px，内边距若为 0，文字会直接贴着色条；
     与右侧及 .crd-item-detail 的 8px 对齐 */
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(245, 243, 238, 0.55);
  border: 1px solid rgba(200, 196, 188, 0.35);
}

/* 复选框与占位符只占一个 14px 的方形，且不参与撑高行：
   el-checkbox 自带 height:32px，会把这一行拉到 32px 高，
   而展开后 .crd-item-detail 是独立块，视觉上就"错行"了。
   对齐靠下方 .crd-item-text 的首行高度，不靠 flex 居中。 */
.crd-item > .el-checkbox {
  flex: 0 0 14px;
  width: 14px;
  height: 14px;
  /* 与 .crd-item-text 首行（12px × 1.5 = 18px）垂直居中 */
  margin-top: 2px;
  margin-right: 0;
}
.crd-item.is-settled { opacity: 0.6; }

/* 左侧色条承载语义（§9.2） */
.crd-item--add    { border-left: 3px solid #4a7c57; }
.crd-item--update { border-left: 3px solid #3f5c6e; }
.crd-item--danger { border-left: 3px solid #a63d32; }

/* 占位符与复选框同宽同高、同样上边距，保证有无勾选框时文字起点一致 */
.crd-item-placeholder {
  flex: 0 0 14px;
  width: 14px;
  height: 14px;
  margin-top: 2px;
}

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
.crd-item--danger .crd-item-text { color: #a63d32; }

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
  align-items: center;
  gap: 6px;
  font-size: 11px;
}
.crd-detail-k { color: var(--gm-text-muted); min-width: 56px; flex-shrink: 0; }
.crd-detail-before { color: #8a8479; text-decoration: line-through; }
.crd-arrow { color: #c4b9a8; }
.crd-detail-after { color: var(--gm-text-primary); }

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

/* 常驻发布条：提示文字在左、按钮在右，中间留白。
   此前这两个类没有任何样式，提示与按钮直接挨在一起。 */
.crd-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.crd-footer-hint {
  /* 说明性文字，比正文小一档；13px 与 .crd-author 同级，保证可读性 */
  font-size: 13px;
  line-height: 1.5;
  color: var(--gm-text-muted);
  /* 撑开剩余空间，把按钮推到右端，文字不再紧贴按钮 */
  margin-right: auto;
  /* el-drawer__footer 自带 text-align:right，这里覆盖掉：
     文字换行时要从左起排，不能右对齐 */
  text-align: left;
}
</style>
