<template>
  <div class="invite-page">
    <div v-if="state === 'loading'" class="share-center">
      <div class="share-spinner"></div>
      <p>加载中…</p>
    </div>

    <div v-else-if="state === 'error'" class="share-center">
      <div class="share-error-icon">🔗</div>
      <p class="share-error-title">{{ errorTitle }}</p>
      <p class="share-error-sub">{{ errorSub }}</p>
      <router-link class="invite-link-btn" to="/">返回首页</router-link>
    </div>

    <div v-else class="share-center">
      <LogoIcon class="invite-logo" aria-hidden="true" />
      <p class="share-error-title">协作邀请</p>
      <p class="share-error-sub invite-copy">
        <strong>{{ preview.inviterName }}</strong>
        创建了「{{ preview.treeName }}」<br>
        邀请你一起维护
      </p>

      <template v-if="!authStore.isLoggedIn">
        <p class="invite-hint">需登录后才能接受邀请</p>
        <button class="invite-primary-btn" @click="loginVisible = true">
          登录后接受
        </button>
      </template>

      <template v-else>
        <button
          class="invite-primary-btn"
          :disabled="accepting"
          @click="handleAccept"
        >
          {{ accepting ? '接受中…' : '接受邀请' }}
        </button>
        <p v-if="acceptError" class="invite-accept-error">{{ acceptError }}</p>
      </template>
    </div>

    <AuthLoginDialog v-model="loginVisible" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import LogoIcon from '@/assets/logo.svg?component'
import AuthLoginDialog from '../components/dialogs/AuthLoginDialog.vue'
import { acceptInvite, previewInvite } from '../services/collabService'
import { fetchCloudTrees, pullTree, setLocalCloudTs } from '../services/syncService'
import { useAuthStore } from '../stores/authStore'
import { useTreeListStore } from '../stores/treeListStore'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const treeListStore = useTreeListStore()

/** 接受后合并云端列表（勿调 useCloudSync，避免重复注册 watch） */
async function refreshAfterAccept(preferredTreeId) {
  if (!authStore.userId) return
  const cloudTrees = await fetchCloudTrees(authStore.userId)
  const acceptedOwnerName = preferredTreeId ? (preview.value.inviterName || '') : ''
  for (const ct of cloudTrees) {
    const myRole = ct.my_role || 'owner'
    const ownerName = preferredTreeId && ct.id === preferredTreeId ? acceptedOwnerName : ''
    const existed = treeListStore.trees.some(t => t.id === ct.id)
    if (existed) {
      treeListStore.setTreeRole(ct.id, myRole)
      if (ownerName) treeListStore.setOwnerName(ct.id, ownerName)
    } else {
      treeListStore.addTreeIfAbsent(ct.id, ct.name, ct.created_at, {
        dateCalendar: ct.date_calendar === 'lunar' ? 'lunar' : 'solar',
        marriagePolicy: ct.marriage_policy,
        myRole,
        // 协作树归属邀请方：列名是 `trees.user_id`。
        // 缺了它就会把协作树当成本机草稿（isDraft 判 ownerUserId 为空），
        // 与 useCloudSync.mergeCloudTreeList 的口径保持一致。
        ownerUserId: myRole === 'owner' ? authStore.userId : (ct.user_id ?? null),
        ...(ownerName ? { ownerName } : {}),
      })
      try {
        const data = await pullTree(ct.id)
        localStorage.setItem(`zu_pu_tree_${ct.id}`, JSON.stringify({
          members: data.members,
          relationships: data.relationships,
          titleAliases: data.titleAliases || {},
        }))
        treeListStore.updateTreeSettings(ct.id, {
          name: data.name,
          dateCalendar: data.dateCalendar === 'lunar' ? 'lunar' : 'solar',
          marriagePolicy: data.marriagePolicy,
        })
        setLocalCloudTs(ct.id, data.updatedAt)
      } catch (e) {
        console.warn('[invite] pull after accept', ct.id, e)
      }
    }
  }
  const targetId = preferredTreeId && treeListStore.trees.some(t => t.id === preferredTreeId)
    ? preferredTreeId
    : treeListStore.trees[0]?.id
  if (targetId) treeListStore.switchTree(targetId)
}

const state = ref('loading') // loading | ready | error
const preview = ref({ treeName: '', inviterName: '', role: '', valid: false, reason: null })
const loginVisible = ref(false)
const accepting = ref(false)
const acceptError = ref('')

const REASON_COPY = {
  INVITE_NOT_FOUND: { title: '邀请链接无效', sub: '请向族谱所有者重新获取协作邀请。' },
  INVITE_EXPIRED: { title: '邀请已过期', sub: '请向族谱所有者重新获取协作邀请。' },
  INVITE_REVOKED: { title: '邀请已被撤销', sub: '请向族谱所有者重新获取协作邀请。' },
}

const errorTitle = computed(() => {
  const r = preview.value.reason
  return REASON_COPY[r]?.title || '邀请链接无效'
})

const errorSub = computed(() => {
  const r = preview.value.reason
  return REASON_COPY[r]?.sub || '请向族谱所有者重新获取协作邀请。'
})

async function loadPreview() {
  const token = route.params.token
  state.value = 'loading'
  acceptError.value = ''
  try {
    const data = await previewInvite(token)
    preview.value = {
      treeName: data.treeName || '未知族谱',
      inviterName: data.inviterName || '族谱所有者',
      role: data.role || '',
      valid: Boolean(data.valid),
      reason: data.reason || null,
    }
    state.value = data.valid ? 'ready' : 'error'
  } catch (e) {
    preview.value = {
      treeName: '',
      inviterName: '',
      role: '',
      valid: false,
      reason: e?.code || 'INVITE_NOT_FOUND',
    }
    state.value = 'error'
  }
}

async function handleAccept() {
  const token = route.params.token
  accepting.value = true
  acceptError.value = ''
  try {
    const result = await acceptInvite(token)
    await refreshAfterAccept(result?.treeId)
    ElMessage.success(`已加入「${result?.treeName || preview.value.treeName}」`)
    router.push('/app')
  } catch (e) {
    const code = e?.code
    if (code === 'ALREADY_OWNER') {
      acceptError.value = '你已是该族谱的所有者'
    } else if (code === 'INVITE_EXPIRED') {
      acceptError.value = '邀请已过期'
      state.value = 'error'
      preview.value.reason = 'INVITE_EXPIRED'
    } else if (code === 'INVITE_REVOKED') {
      acceptError.value = '邀请已被撤销'
      state.value = 'error'
      preview.value.reason = 'INVITE_REVOKED'
    } else if (code === 'INVITE_NOT_FOUND') {
      acceptError.value = '邀请链接无效'
      state.value = 'error'
      preview.value.reason = 'INVITE_NOT_FOUND'
    } else {
      acceptError.value = e?.message || '接受失败，请重试'
    }
  } finally {
    accepting.value = false
  }
}

onMounted(loadPreview)

// 登录成功后弹窗关闭，留在邀请页；可直接点「接受邀请」
watch(
  () => authStore.isLoggedIn,
  (loggedIn) => {
    if (loggedIn) loginVisible.value = false
  },
)
</script>

<style scoped>
.invite-page {
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background-color: var(--gm-canvas, #ece7db);
  background-image:
    radial-gradient(ellipse 120% 80% at 50% 0%, rgba(255, 250, 240, 0.45), transparent 55%),
    radial-gradient(ellipse 90% 70% at 80% 100%, rgba(160, 140, 110, 0.08), transparent 50%);
}

.share-center {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 12px;
  color: var(--gm-text-muted, #888);
  padding: 24px;
  text-align: center;
}

.share-spinner {
  width: 36px;
  height: 36px;
  border: 3px solid rgba(74, 124, 87, 0.2);
  border-top-color: #4a7c57;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.share-error-icon {
  font-size: 48px;
}
.invite-logo {
  width: 56px;
  height: 56px;
  color: var(--gm-relation, #4a7c57);
  opacity: 0.85;
}
.share-error-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--gm-text-primary, #333);
  margin: 0;
}
.share-error-sub {
  font-size: 13px;
  color: var(--gm-text-muted, #999);
  margin: 0;
  line-height: 1.55;
  max-width: 320px;
}
.share-error-sub strong {
  color: #4a7c57;
  font-weight: 600;
}

.invite-copy {
  font-size: 14px;
  color: var(--gm-ink, #3a3832);
  max-width: 360px;
}

.invite-hint {
  font-size: 12px;
  color: var(--gm-text-muted, #999);
  margin: 4px 0 0;
}

.invite-primary-btn {
  margin-top: 8px;
  height: 36px;
  padding: 0 20px;
  border: none;
  border-radius: 8px;
  background: #4a7c57;
  color: #fff;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.12s;
}
.invite-primary-btn:hover:not(:disabled) {
  background: #3d6849;
}
.invite-primary-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.invite-link-btn {
  margin-top: 8px;
  font-size: 13px;
  color: #4a7c57;
  text-decoration: underline;
}

.invite-accept-error {
  margin: 0;
  color: #c0392b;
  font-size: 12px;
}
</style>
