<template>
  <el-dialog
    :model-value="modelValue"
    title="退出登录"
    width="380px"
    align-center
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <p class="signout-hint">
      退出时会先把「我的族谱」同步到云端，上传成功后再从本机清除。
      未上传成功的会留在本机，下次登录自动补传。协作中的族谱会从本机移除；未登录时创建的草稿族谱保留。
    </p>
    <p v-if="pendingSummary" class="signout-count">{{ pendingSummary }}</p>
    <template #footer>
      <el-button :disabled="busy" @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="busy" @click="confirmSignOut">确认退出</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeStore } from '../../stores/treeStore'
import { getLocalCloudTs, getCloudCounts, pushTree, setLocalCloudTs, SyncConflictError } from '../../services/syncService'
import { evaluateShrink, SHRINK_MIN_LOST, SHRINK_RATIO } from '../../services/syncGuard'
import { localDataSummary } from '../../services/historyService'

const props = defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const authStore     = useAuthStore()
const treeListStore = useTreeListStore()
const treeStore     = useTreeStore()

const busy = ref(false)

/** 待上传（归属本账号的 owner 树）数量，用于退出前告知用户会发生什么 */
const pendingSummary = computed(() => {
  const own = treeListStore.trees.filter(
    (t) => (t.myRole || 'owner') === 'owner' && t.ownerUserId === authStore.userId,
  )
  if (own.length === 0) return ''
  return `将同步 ${own.length} 个「我的族谱」到云端`
})

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) busy.value = false
  },
)

/** 非 owner 协作树一律清本地并从列表移除 */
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

function clearCanvas() {
  treeStore.members.splice(0)
  treeStore.relationships.splice(0)
  treeStore.currentMember = null
}

/**
 * 退出前把「我的族谱」推上云端。
 *
 * 为什么必须先上传成功才清本地：退出是高频操作，如果先清后传，
 * 断网/超时一次就等于把用户没上云的编辑直接抹掉。宁可保留在本地，
 * 下次登录由登录同步按 ownerUserId 静默补传。
 *
 * @returns {{ uploaded: number, keptLocal: number }}
 */
async function flushOwnTrees() {
  const own = treeListStore.trees.filter(
    (t) => (t.myRole || 'owner') === 'owner' && t.ownerUserId === authStore.userId,
  )

  let uploaded = 0
  let keptLocal = 0

  for (const t of own) {
    const isActive = t.id === treeListStore.activeTreeId
    // 激活树先落盘，保证推的是最新内容
    if (isActive) treeStore.saveTree(t.id)

    const summary = localDataSummary(t.id)
    // 空树没有上传价值，也不该占着本地：直接清掉
    if (summary.members === 0 && summary.relationships === 0) {
      treeListStore.deleteTree(t.id)
      continue
    }

    try {
      const raw = localStorage.getItem(`zu_pu_tree_${t.id}`)
      const fd = raw ? JSON.parse(raw) : { members: [], relationships: [], titleAliases: {} }

      // 退出时会推整树（替换语义）。若本地数据看起来不完整，宁可不上传：
      // 把树留在本机（ownerUserId 明确），下次登录会再补传一次，
      // 也不会用残缺数据把云端全量覆盖掉。
      try {
        const cloud = await getCloudCounts(t.id)
        const verdict = evaluateShrink(
          cloud,
          { members: fd.members?.length ?? 0, relationships: fd.relationships?.length ?? 0 },
          { minLost: SHRINK_MIN_LOST, ratio: SHRINK_RATIO },
        )
        if (verdict.block) {
          keptLocal += 1
          console.warn('[signout] local looks incomplete, keep local instead of overwriting cloud', t.id)
          continue
        }
      } catch {
        // 拉不到云端计数就不拦，交给 RPC 乐观锁兜底
      }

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
      )
      setLocalCloudTs(t.id, res.updatedAt)
      uploaded += 1
      treeListStore.deleteTree(t.id)
    } catch (e) {
      // 上传失败：保留本地，下次登录自动补传（ownerUserId 仍在，属主明确）
      keptLocal += 1
      if (e instanceof SyncConflictError) {
        console.warn('[signout] tree has newer cloud version, keep local', t.id)
      } else {
        console.warn('[signout] upload failed, keep local', t.id, e)
      }
    }
  }

  if (uploaded > 0) treeStore.members.splice(0)
  return { uploaded, keptLocal }
}

async function confirmSignOut() {
  busy.value = true
  try {
    const { uploaded, keptLocal } = await flushOwnTrees()

    // 协作树总从本机移除（云端 owner 是别人，绝不能推）
    clearCollaboratorTrees()

    if (!treeListStore.activeTreeId) clearCanvas()

    await authStore.signOut()

    if (keptLocal > 0) {
      ElMessage.warning(
        `${uploaded} 个族谱已同步；${keptLocal} 个上传失败，已保留在本机，下次登录会自动补传`,
      )
    } else if (uploaded > 0) {
      ElMessage.success(`${uploaded} 个族谱已同步到云端，本机数据已清理`)
    } else {
      ElMessage.info('已退出登录')
    }

    emit('update:modelValue', false)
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
</style>
