<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="(v) => emit('update:modelValue', v)"
    title="邀请协作"
    width="440px"
    align-center
  >
    <div class="collab-body">
      <p class="collab-tree-name">「{{ treeName }}」</p>
      <p class="collab-tip">
        邀请已注册用户一起维护族谱（需登录接受）。协作者会出现在对方的族谱列表中，可编辑成员与关系。只想让对方看看，请用「分享链接」。
      </p>

      <!-- 创建邀请 -->
      <div class="collab-section">
        <div class="collab-section-title">创建邀请链接</div>
        <button
          class="collab-gen-btn"
          :disabled="creating"
          @click="handleCreate"
        >
          {{ creating ? '创建中…' : '生成邀请链接（5 天有效）' }}
        </button>
        <div v-if="lastCreatedUrl" class="collab-url-row">
          <input
            class="collab-url-input"
            readonly
            :value="lastCreatedUrl"
            @focus="(e) => e.target.select()"
          />
          <button class="collab-copy-btn" @click="copyUrl(lastCreatedUrl)">复制</button>
        </div>
      </div>

      <!-- 未过期邀请 -->
      <div class="collab-section">
        <div class="collab-section-title">有效邀请</div>
        <div v-if="loading" class="collab-muted">加载中…</div>
        <div v-else-if="!invites.length" class="collab-muted">暂无有效邀请</div>
        <ul v-else class="collab-list">
          <li v-for="inv in invites" :key="inv.id" class="collab-item">
            <div class="collab-item-main">
              <span class="collab-badge editor">协作者</span>
              <span class="collab-item-meta">{{ expiryLabel(inv.expiresAt) }}</span>
            </div>
            <div class="collab-item-actions">
              <button class="collab-text-btn" @click="copyInviteLink(inv.token)">复制链接</button>
              <button
                class="collab-text-btn danger"
                :disabled="revokingId === inv.id"
                @click="handleRevoke(inv)"
              >
                撤销
              </button>
            </div>
          </li>
        </ul>
      </div>

      <!-- 协作者 -->
      <div class="collab-section">
        <div class="collab-section-title">协作者</div>
        <div v-if="loading" class="collab-muted">加载中…</div>
        <div v-else-if="!collaborators.length" class="collab-muted">暂无协作者</div>
        <ul v-else class="collab-list">
          <li v-for="c in collaborators" :key="c.userId" class="collab-item">
            <div class="collab-item-main">
              <span class="collab-email">{{ c.email || c.userId.slice(0, 8) + '…' }}</span>
              <span class="collab-badge editor">协作者</span>
            </div>
            <button
              class="collab-text-btn danger"
              :disabled="removingId === c.userId"
              @click="handleRemove(c)"
            >
              移除
            </button>
          </li>
        </ul>
      </div>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { ref, watch } from 'vue'
import {
  createInvite,
  listCollaborators,
  listInvites,
  removeCollaborator,
  revokeInvite,
} from '../../services/collabService'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeId: { type: String, default: '' },
  treeName: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue'])

const creating = ref(false)
const lastCreatedUrl = ref('')
const loading = ref(false)
const invites = ref([])
const collaborators = ref([])
const revokingId = ref(null)
const removingId = ref(null)

function expiryLabel(expiresAt) {
  if (!expiresAt) return ''
  const d = new Date(expiresAt)
  const days = Math.max(0, Math.ceil((d - Date.now()) / 86400000))
  return `${days} 天后到期（${d.toLocaleDateString('zh-CN')}）`
}

function inviteUrl(token) {
  return `${window.location.origin}/invite/${token}`
}

async function reload() {
  if (!props.treeId) return
  loading.value = true
  try {
    const [inv, cols] = await Promise.all([
      listInvites(props.treeId),
      listCollaborators(props.treeId),
    ])
    invites.value = inv
    collaborators.value = cols
  } catch (e) {
    ElMessage.error('加载协作信息失败：' + (e?.message ?? ''))
  } finally {
    loading.value = false
  }
}

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    lastCreatedUrl.value = ''
    reload()
  },
)

async function handleCreate() {
  creating.value = true
  try {
    const data = await createInvite(props.treeId)
    lastCreatedUrl.value =
      data.url?.startsWith('http') ? data.url : inviteUrl(data.token)
    await reload()
    ElMessage.success('邀请链接已创建')
  } catch (e) {
    ElMessage.error('创建失败：' + (e?.message ?? ''))
  } finally {
    creating.value = false
  }
}

async function copyUrl(url) {
  try {
    await navigator.clipboard.writeText(url)
    ElMessage.success('链接已复制')
  } catch {
    ElMessage.warning('复制失败，请手动复制')
  }
}

function copyInviteLink(token) {
  copyUrl(inviteUrl(token))
}

async function handleRevoke(inv) {
  try {
    await ElMessageBox.confirm('撤销后此链接将立即失效，确认？', '撤销邀请', {
      confirmButtonText: '撤销',
      cancelButtonText: '取消',
      type: 'warning',
    })
    revokingId.value = inv.id
    await revokeInvite(inv.id)
    if (lastCreatedUrl.value.includes(inv.token)) lastCreatedUrl.value = ''
    await reload()
    ElMessage.success('邀请已撤销')
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('撤销失败：' + (e?.message ?? ''))
  } finally {
    revokingId.value = null
  }
}

async function handleRemove(c) {
  try {
    await ElMessageBox.confirm(
      `确认移除协作者「${c.email || c.userId}」？对方本地数据将在下次同步时清除。`,
      '移除协作者',
      { confirmButtonText: '移除', cancelButtonText: '取消', type: 'warning' },
    )
    removingId.value = c.userId
    await removeCollaborator(props.treeId, c.userId)
    await reload()
    ElMessage.success('已移除协作者')
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('移除失败：' + (e?.message ?? ''))
  } finally {
    removingId.value = null
  }
}
</script>

<style scoped>
.collab-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.collab-tree-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--gm-text-primary);
  margin: 0;
}
.collab-tip {
  font-size: 13px;
  color: var(--gm-text-muted);
  margin: 0;
  line-height: 1.6;
}
.collab-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.collab-section-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--gm-ink, #3a3832);
  letter-spacing: 0.02em;
}
.collab-gen-btn {
  padding: 8px 0;
  width: 100%;
  background: #4a7c57;
  color: #fff;
  border: none;
  border-radius: 8px;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.12s;
}
.collab-gen-btn:hover:not(:disabled) {
  background: #3d6849;
}
.collab-gen-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.collab-url-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.collab-url-input {
  flex: 1;
  font-size: 12px;
  padding: 6px 10px;
  border: 1px solid rgba(200, 196, 188, 0.8);
  border-radius: 7px;
  background: rgba(245, 243, 238, 0.8);
  color: var(--gm-text-primary);
  outline: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.collab-copy-btn {
  padding: 6px 14px;
  background: #4a7c57;
  color: #fff;
  border: none;
  border-radius: 7px;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.collab-copy-btn:hover {
  background: #3d6849;
}
.collab-muted {
  font-size: 12px;
  color: var(--gm-text-muted);
}
.collab-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 160px;
  overflow-y: auto;
}
.collab-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: rgba(245, 243, 238, 0.6);
  border: 1px solid rgba(200, 196, 188, 0.5);
  border-radius: 7px;
}
.collab-item-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}
.collab-item-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}
.collab-email {
  font-size: 12px;
  color: var(--gm-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.collab-item-meta {
  font-size: 11px;
  color: var(--gm-text-muted);
}
.collab-badge {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 8px;
  flex-shrink: 0;
}
.collab-badge.editor {
  background: rgba(74, 124, 87, 0.12);
  color: #4a7c57;
  border: 1px solid rgba(74, 124, 87, 0.25);
}
.collab-text-btn {
  background: none;
  border: none;
  padding: 2px 4px;
  font-size: 12px;
  color: #4a7c57;
  cursor: pointer;
}
.collab-text-btn:hover:not(:disabled) {
  text-decoration: underline;
}
.collab-text-btn.danger {
  color: #c0392b;
}
.collab-text-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
