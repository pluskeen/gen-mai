<template>
  <!-- 弹框 1：退出登录 -->
  <el-dialog
    :model-value="modelValue"
    title="退出登录"
    width="380px"
    align-center
    :close-on-click-modal="!busy"
    :close-on-press-escape="!busy"
    :show-close="!busy"
    @update:model-value="onMainVisible"
  >
    <p class="signout-hint">
      退出时会把本地数据同步到云端，成功后清理本地数据。
    </p>
    <p v-if="localResolvedTrees.length > 0" class="signout-local">
      以下族谱有<b>已在本机处理、尚未同步</b>的提交：
      <span class="signout-local-list">{{ localResolvedDetail }}</span>
      点「同步并退出」会把它们一起写入云端。<br />
      点「放弃本机改动」则：<br />
      ① 已合并的内容回到「待合」状态（提交包仍是待合，下次登录可重新处理）；<br />
      ② 族谱内容本身仍会同步到云端。<br />
      也可以先取消，到对应族谱的「变更合并」抽屉里单独同步（会先切到那棵树）。
    </p>
    <p v-if="pendingSummary" class="signout-count">{{ pendingSummary }}</p>
    <template #footer>
      <el-button :disabled="busy" @click="closeMain">取消</el-button>
      <el-button
        v-if="localResolvedTrees.length > 0"
        type="warning"
        plain
        :disabled="busy"
        @click="discardLocalAndSync"
      >放弃本机改动</el-button>
      <el-button type="primary" :loading="busy" @click="syncAndSignOut">同步并退出</el-button>
    </template>
  </el-dialog>

  <!-- 弹框 2：同步失败（可关闭，回到弹框 1） -->
  <el-dialog
    v-model="failDialogVisible"
    title="同步失败"
    width="380px"
    align-center
    :close-on-click-modal="!busy"
    :close-on-press-escape="!busy"
    :show-close="!busy"
  >
    <p class="signout-hint">{{ failHint }}</p>
    <template #footer>
      <el-button type="primary" :loading="busy" @click="retrySync">重试</el-button>
      <el-button type="danger" :disabled="busy" @click="forceSignOut">强制退出</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeStore } from '../../stores/treeStore'
import { getLocalCloudTs, getCloudCounts, pushTree, setLocalCloudTs, SyncConflictError, ResolveMismatchError } from '../../services/syncService'
import { evaluateShrink, SHRINK_MIN_LOST, SHRINK_RATIO } from '../../services/syncGuard'
import { clearOrphanTreeLocalData } from '../../services/storageSchema'
import {
  listTreesWithLocalResolved,
  localResolvePayload,
  settleLocalResolved,
} from '../../services/localReviewDecisions'

const props = defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const authStore     = useAuthStore()
const treeListStore = useTreeListStore()
const treeStore     = useTreeStore()

const busy = ref(false)
const failDialogVisible = ref(false)
/** @type {import('vue').Ref<'upload' | 'shrink' | 'retry'>} */
const failKind = ref('upload')

const failHint = computed(() => {
  if (failKind.value === 'shrink') {
    return '本地数据看起来不完整，已中止上传以免覆盖云端。可先导出备份，或强制退出，将清除本地数据。'
  }
  if (failKind.value === 'retry') {
    return '同步仍未成功，本地数据未清理。可再次重试，或强制退出。'
  }
  return '同步未成功，本地数据未清理。可重试，或强制退出，将清除本地数据。'
})

/** 待上传（归属本账号的 owner 树）数量 */
const pendingSummary = computed(() => {
  const own = listOwnTrees()
  if (own.length === 0) return ''
  return `将同步 ${own.length} 个「我的族谱」到云端`
})

/**
 * 本机已处理、尚未同步的提交所在族谱。
 *
 * 纯本机计算（见 services/localReviewDecisions），不查网络：退出是高频动作，
 * 且断网时也得如实告诉用户「本机还有什么没上云」。
 */
const localResolvedTrees = computed(() =>
  listTreesWithLocalResolved(listOwnTrees()),
)

const localResolvedDetail = computed(() =>
  localResolvedTrees.value
    .map(t => {
      const parts = []
      if (t.accepted) parts.push(`${t.accepted} 个已接受`)
      if (t.rejected) parts.push(`${t.rejected} 个已拒绝`)
      return `「${t.name}」${parts.join('、')}`
    })
    .join('；'),
)

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) {
      busy.value = false
      failDialogVisible.value = false
      failKind.value = 'upload'
    } else {
      failDialogVisible.value = false
    }
  },
)

function listOwnTrees() {
  return treeListStore.trees.filter(
    (t) => (t.myRole || 'owner') === 'owner' && t.ownerUserId === authStore.userId,
  )
}

function onMainVisible(v) {
  // 上传中不可关闭
  if (busy.value && !v) return
  emit('update:modelValue', v)
}

function closeMain() {
  if (busy.value) return
  emit('update:modelValue', false)
}

function clearCanvas() {
  treeStore.members.splice(0)
  treeStore.relationships.splice(0)
  treeStore.currentMember = null
}

/** 非 owner 协作树一律清本地 */
function clearCollaboratorTrees() {
  const collabIds = treeListStore.trees
    .filter((t) => t.myRole === 'editor')
    .map((t) => t.id)
  const activeWasCollab = collabIds.includes(treeListStore.activeTreeId)

  for (const id of collabIds) {
    treeListStore.deleteTree(id)
  }

  if (activeWasCollab) {
    if (treeListStore.activeTreeId) {
      treeStore.loadTree(treeListStore.activeTreeId)
    } else {
      clearCanvas()
    }
  }
}

/** 清「我的族谱」（不含草稿） */
function clearOwnTrees() {
  const ids = listOwnTrees().map((t) => t.id)
  const activeWasOwn = ids.includes(treeListStore.activeTreeId)
  for (const id of ids) {
    treeListStore.deleteTree(id)
  }
  if (activeWasOwn && !treeListStore.activeTreeId) clearCanvas()
}

/**
 * 退出前把「我的族谱」推上云端（含空谱，与日常同步一致）。
 *
 * 同步 = 推正式树 + 把本机已接受 / 已拒绝的提交一并结案（push_tree 同一事务）。
 * 所以「本机处理过的提交」不会因为退出而丢失决定：要么这次一起上云，
 * 要么用户点了「放弃本机改动」显式作废。
 *
 * 没有任何闸门：树上仍有别的待合包也照常推送，那些包留在云端，
 * 下次登录照常出现在抽屉里。全成功才清本地；任一步失败则本地一律不动。
 * 收缩拦截视为失败，避免用残缺/空数据覆盖云端。
 *
 * @param {{ discardLocal?: boolean }} [options]
 *   discardLocal true = 先清掉本机已处理清单（放弃这些决定，树内容仍按本机现状推送）
 * @returns {{ ok: true, uploaded: number } | { ok: false, reason: 'upload' | 'shrink' }}
 */
async function flushOwnTrees({ discardLocal = false } = {}) {
  const own = listOwnTrees()
  const toUpload = []

  for (const t of own) {
    // 只有画布里真的装着这棵树才落盘：saveTree 写的是当前 members，
    // 内存停在别的树上时会串树（§4.7）。
    if (t.id === treeStore.loadedTreeId) treeStore.saveTree(t.id)

    const raw = localStorage.getItem(`zu_pu_tree_${t.id}`)
    const fd = raw ? JSON.parse(raw) : { members: [], relationships: [], titleAliases: {} }

    try {
      const cloud = await getCloudCounts(t.id)
      const verdict = evaluateShrink(
        cloud,
        { members: fd.members?.length ?? 0, relationships: fd.relationships?.length ?? 0 },
        { minLost: SHRINK_MIN_LOST, ratio: SHRINK_RATIO },
      )
      if (verdict.block) {
        console.warn('[signout] local looks incomplete, abort upload', t.id)
        return { ok: false, reason: 'shrink' }
      }
    } catch {
      // 拉不到云端计数就不拦，交给 RPC 乐观锁兜底
    }

    // 「放弃本机改动」不清清单：等推送真的成功后再清。
    // 若在这里先清，中途失败会留下「决定已丢、树内容还在本机」的状态。
    toUpload.push({ tree: t, fd })
  }

  let uploaded = 0
  for (const { tree: t, fd } of toUpload) {
    try {
      const payload = discardLocal
        ? { resolvingSubmissionIds: null, rejectingSubmissions: null }
        : localResolvePayload(t.id)
      // 只清这次真的传上去的 id：payload 可能只覆盖本机一部分决定

      const res = await pushTree(
        t.id,
        t.name,
        {
          members: fd.members ?? [],
          relationships: fd.relationships ?? [],
          titleAliases: fd.titleAliases ?? {},
          dateCalendar: t.dateCalendar === 'lunar' ? 'lunar' : 'solar',
          marriagePolicy: t.marriagePolicy,
        },
        getLocalCloudTs(t.id),
        payload,
      )
      setLocalCloudTs(t.id, res.updatedAt)
      settleLocalResolved(t.id, payload)
      uploaded += 1
    } catch (e) {
      if (e instanceof SyncConflictError) {
        console.warn('[signout] tree has newer cloud version, abort', t.id)
      } else if (e instanceof ResolveMismatchError) {
        console.warn('[signout] submissions changed elsewhere, abort', t.id)
      } else {
        console.warn('[signout] upload failed, abort', t.id, e)
      }
      // 本机数据一律不动：下次登录还能重试（提交包在云端仍是 pending）
      return { ok: false, reason: 'upload' }
    }
  }

  // 全成功：清已上云的「我的族谱」+ 协作树
  for (const { tree } of toUpload) {
    treeListStore.deleteTree(tree.id)
  }
  clearCollaboratorTrees()
  if (!treeListStore.activeTreeId) clearCanvas()
  // 进行中的状态查询可能在删树之后把指纹写回，这里按剩余列表再扫一遍
  clearOrphanTreeLocalData(treeListStore.trees.map((t) => t.id))

  return { ok: true, uploaded }
}

/** 放弃本机已处理的提交决定，然后同步并退出 */
async function discardLocalAndSync() {
  try {
    await ElMessageBox.confirm(
      '① 已合并的内容回到「待合」状态：提交包仍是待合，下次登录可重新处理；\n' +
      '② 族谱内容本身仍会同步到云端。',
      '放弃本机改动',
      {
        confirmButtonText: '放弃并同步退出',
        cancelButtonText: '取消',
        type: 'warning',
      },
    )
  } catch {
    return
  }
  await runSignOut({ discardLocal: true })
}

async function finishSignOut({ uploaded }) {
  await authStore.signOut()
  // signOut 等待期间，退出前发出的查询仍可能把指纹写回
  clearOrphanTreeLocalData(treeListStore.trees.map((t) => t.id))
  failDialogVisible.value = false
  emit('update:modelValue', false)
  if (uploaded > 0) {
    ElMessage.success(`${uploaded} 个族谱已同步到云端，本地数据已清理`)
  } else {
    ElMessage.info('已退出登录')
  }
}

function openFailDialog(reason) {
  failKind.value = reason
  failDialogVisible.value = true
}

/** 同步（可带「放弃本机改动」）并退出 */
async function runSignOut({ discardLocal = false } = {}) {
  busy.value = true
  try {
    ElMessage.info('同步中')
    const result = await flushOwnTrees({ discardLocal })
    if (result.ok) {
      await finishSignOut(result)
    } else {
      openFailDialog(result.reason)
    }
  } finally {
    busy.value = false
  }
}

async function syncAndSignOut() {
  await runSignOut()
}

async function retrySync() {
  busy.value = true
  try {
    ElMessage.info('同步中')
    const result = await flushOwnTrees()
    if (result.ok) {
      await finishSignOut(result)
    } else {
      // 仍留在弹框 2，文案改为「仍未成功」
      failKind.value = result.reason === 'shrink' ? 'shrink' : 'retry'
    }
  } finally {
    busy.value = false
  }
}

async function forceSignOut() {
  try {
    await ElMessageBox.confirm(
      '确定强制退出？本地数据将被清除，且不会尝试上传到云端。如需保留，请先导出备份后再强制退出。',
      '强制退出',
      {
        confirmButtonText: '强制退出',
        cancelButtonText: '取消',
        type: 'warning',
      },
    )
  } catch {
    return
  }

  busy.value = true
  try {
    clearOwnTrees()
    clearCollaboratorTrees()
    if (!treeListStore.activeTreeId) clearCanvas()
    clearOrphanTreeLocalData(treeListStore.trees.map((t) => t.id))
    await authStore.signOut()
    clearOrphanTreeLocalData(treeListStore.trees.map((t) => t.id))
    failDialogVisible.value = false
    emit('update:modelValue', false)
    ElMessage.info('已强制退出登录')
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.signout-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--gm-text-muted, #888);
}
.signout-count {
  margin: 10px 0 0;
  font-size: 13px;
  color: var(--gm-ink, #3a3832);
}
.signout-local {
  margin: 10px 0 0;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--gm-ink, #3a3832);
  border-radius: 8px;
  background: rgba(192, 117, 46, 0.08);
  border: 1px solid rgba(192, 117, 46, 0.22);
}
.signout-local-list {
  display: block;
  margin: 2px 0 4px;
  color: var(--gm-text-primary, #3a3832);
  word-break: break-all;
}
</style>
