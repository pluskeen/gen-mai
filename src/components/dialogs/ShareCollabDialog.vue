<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="(v) => emit('update:modelValue', v)"
    :title="`「${treeName}」`"
    width="460px"
    align-center
    class="share-collab-dialog"
  >
    <el-tabs v-if="!isEditor" v-model="activeTab" class="sc-tabs">
      <el-tab-pane label="邀请协作" name="collab" />
      <el-tab-pane label="分享家谱" name="share" />
    </el-tabs>

    <!-- 邀请协作 / 协作者只读信息 -->
    <div v-show="isEditor || activeTab === 'collab'" class="sc-pane">
      <!-- 协作者：拥有者与族谱设置（只读） -->
      <div v-if="isEditor" class="sc-section">
        <div class="sc-section-title">族谱信息</div>
        <div v-if="ownerLoading" class="sc-muted">加载中…</div>
        <dl v-else class="sc-info">
          <div class="sc-info-row">
            <dt>拥有者</dt>
            <dd>{{ ownerDisplayName }}</dd>
          </div>
          <div class="sc-info-row">
            <dt>族谱名称</dt>
            <dd>{{ treeName || '—' }}</dd>
          </div>
          <div class="sc-info-row">
            <dt>日期偏好</dt>
            <dd>{{ dateCalendarLabel }}</dd>
          </div>
          <div class="sc-info-row">
            <dt>婚姻制度</dt>
            <dd>{{ marriagePolicyLabel }}</dd>
          </div>
        </dl>
      </div>

      <div v-if="!isEditor" class="sc-section">
        <div class="sc-section-title">创建邀请链接</div>

        <div v-if="inviteBlockedIssues.length" class="sc-blocked">
          <div class="sc-blocked-row">
            <el-tooltip content="族谱存在错误时无法邀请，修正后可继续。" placement="top">
              <span class="sc-blocked-icon" aria-hidden="true">!</span>
            </el-tooltip>
            <span class="sc-blocked-text">有 {{ inviteBlockedIssues.length }} 个错误</span>
            <button class="sc-blocked-link" @click="openHealthChecks">查看详情</button>
          </div>
        </div>

        <button
          class="sc-gen-btn"
          :disabled="creating || inviteBlockedIssues.length > 0"
          @click="handleCreateInvite"
        >
          {{ creating ? '创建中…' : '生成邀请链接（5 天有效）' }}
        </button>

        <div v-if="lastCreatedUrl" class="sc-url-row">
          <input
            class="sc-url-input"
            readonly
            :value="lastCreatedUrl"
            @focus="(e) => e.target.select()"
          />
          <button class="sc-copy-btn" @click="copyUrl(lastCreatedUrl)">复制</button>
        </div>
      </div>

      <div v-if="!isEditor" class="sc-section">
        <div class="sc-section-title">
          变更合并
          <el-tooltip
            content="按协作者分组；同作者按时间依次整包合并，不同协作者可分别处理。"
            placement="top"
          >
            <span class="sc-help-icon" aria-hidden="true">!</span>
          </el-tooltip>
        </div>
        <button class="sc-gen-btn" @click="openReview">合并变更</button>
      </div>

      <div v-if="!isEditor" class="sc-section">
        <div class="sc-section-title">有效邀请</div>
        <div v-if="collabLoading" class="sc-muted">加载中…</div>
        <div v-else-if="!invites.length" class="sc-muted">暂无有效邀请</div>
        <ul v-else class="sc-list">
          <li v-for="inv in invites" :key="inv.id" class="sc-item">
            <div class="sc-item-main">
              <span class="sc-badge">协作者</span>
              <span class="sc-item-meta">{{ expiryLabel(inv.expiresAt) }}</span>
            </div>
            <div class="sc-item-actions">
              <button class="sc-text-btn" @click="copyInviteLink(inv.token)">复制链接</button>
              <button
                class="sc-text-btn danger"
                :disabled="revokingId === inv.id"
                @click="handleRevokeInvite(inv)"
              >
                撤销
              </button>
            </div>
          </li>
        </ul>
      </div>

      <div class="sc-section">
        <div class="sc-section-title">协作者</div>
        <div v-if="collabLoading" class="sc-muted">加载中…</div>
        <div v-else-if="!collaborators.length" class="sc-muted">暂无协作者</div>
        <ul v-else class="sc-list">
          <li v-for="c in collaborators" :key="c.userId" class="sc-item">
            <div class="sc-item-main">
              <span class="sc-email">{{ c.email || c.userId.slice(0, 8) + '…' }}</span>
            </div>
            <button
              v-if="!isEditor"
              class="sc-text-btn danger"
              :disabled="removingId === c.userId"
              @click="handleRemoveCollaborator(c)"
            >
              移除
            </button>
          </li>
        </ul>
      </div>
    </div>

    <!-- 分享家谱（仅拥有者） -->
    <div v-if="!isEditor" v-show="activeTab === 'share'" class="sc-pane">
      <div v-if="shareLoading" class="sc-muted">加载中…</div>

      <template v-else-if="shareInfo">
        <div class="share-meta">
          <div class="share-meta-row">
            <span class="share-meta-k">有效期</span>
            <span class="share-meta-v">{{ shareExpiryLabel }}</span>
          </div>
          <div class="share-meta-row">
            <span class="share-meta-k">访问密码</span>
            <span class="share-meta-v">{{ shareInfo.hasPassword ? '已开启' : '未设置' }}</span>
          </div>
          <div class="share-meta-row">
            <span class="share-meta-k">访问次数</span>
            <span class="share-meta-v">{{ shareInfo.accessCount ?? 0 }}</span>
          </div>
          <div class="share-meta-row">
            <span class="share-meta-k">最近访问</span>
            <span class="share-meta-v">{{ shareLastAccessLabel }}</span>
          </div>
          <div v-if="shareInfo.hiddenFields.length" class="share-meta-row">
            <span class="share-meta-k">已隐藏</span>
            <span class="share-meta-v share-meta-hidden">{{ shareHiddenLabel }}</span>
          </div>
        </div>
        <div class="sc-url-row">
          <input
            class="sc-url-input"
            readonly
            :value="shareUrl"
            @focus="(e) => e.target.select()"
          />
          <button class="sc-copy-btn" @click="copyShareLink">复制</button>
        </div>
        <button class="share-revoke-btn" :disabled="shareRevoking" @click="handleRevokeShare">
          {{ shareRevoking ? '撤销中…' : '撤销分享' }}
        </button>
        <button
          class="sc-gen-btn sc-gen-btn--secondary"
          :disabled="shareGenerating"
          @click="shareInfo = null"
        >
          重新生成配置
        </button>
      </template>

      <template v-else>
        <div class="share-config-row">
          <span class="share-cfg-label">有效期</span>
          <el-radio-group v-model="newExpiresIn" size="small">
            <el-radio-button :value="7">7 天</el-radio-button>
            <el-radio-button :value="30">30 天</el-radio-button>
            <el-radio-button :value="90">90 天</el-radio-button>
            <!-- value 不能用 null：EP 会当成缺省并回退到已废弃的 label 作值 -->
            <el-radio-button :value="EXPIRES_FOREVER">永久</el-radio-button>
          </el-radio-group>
        </div>
        <div class="share-config-row">
          <span class="share-cfg-label">隐藏字段</span>
          <el-checkbox-group v-model="newHiddenFields" class="share-checks">
            <el-checkbox value="phones">手机号</el-checkbox>
            <el-checkbox value="birthDate">出生日期</el-checkbox>
            <el-checkbox value="deathDate">去世日期</el-checkbox>
            <el-checkbox value="avatar">头像</el-checkbox>
            <el-checkbox value="notes">备注</el-checkbox>
            <el-checkbox value="birthStatus">出身（非婚生）</el-checkbox>
          </el-checkbox-group>
        </div>
        <div class="share-config-row">
          <span class="share-cfg-label">访问密码</span>
          <input
            v-model="newPassword"
            type="password"
            class="share-password-input"
            maxlength="32"
            placeholder="建议设置，至少 6 位；留空则无密码"
          />
        </div>
        <p v-if="!newPassword" class="share-privacy-hint">未设密码，持链接者均可查看。</p>
        <button class="sc-gen-btn" :disabled="shareGenerating" @click="handleGenerateShare">
          {{ shareGenerating ? '生成中…' : '生成分享链接' }}
        </button>
      </template>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>

  <!-- 邀请被错误拦住时，明细在这里查看：复用数据健康中心，不再另写一套列表 -->
  <DataValidationDialog
    v-model="healthVisible"
    :issues="inviteBlockedIssues"
    readonly
  />
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref, watch } from 'vue'
import {
  createInvite,
  getTreeOwner,
  listCollaborators,
  listInvites,
  removeCollaborator,
  revokeInvite,
} from '../../services/collabService'
import { generateShareToken, getShareToken, revokeShareToken } from '../../services/syncService'
import { normalizeMarriagePolicy } from '../../config/relationTypes'
import { useChangeReviewStore } from '../../stores/changeReviewStore'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeValidation } from '../../composables/useTreeValidation'
import DataValidationDialog from './DataValidationDialog.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeId: { type: String, default: '' },
  treeName: { type: String, default: '' },
  /** 打开时默认 tab：collab | share */
  initialTab: { type: String, default: 'collab' },
})
const emit = defineEmits(['update:modelValue'])

const activeTab = ref('collab')

/** 从列表取当前树角色：editor 只读自己的提交，owner 审合所有人的 */
const treeListStore = useTreeListStore()
const currentTree = computed(() => treeListStore.trees.find(t => t.id === props.treeId))
const isEditor = computed(() => currentTree.value?.myRole === 'editor')

const reviewStore = useChangeReviewStore()
const { validateTree } = useTreeValidation()

const ownerLoading = ref(false)
const ownerName = ref('')

/** 拥有者字段展示完整邮箱（getTreeOwner.ownerName / ownerEmail） */
const ownerDisplayName = computed(() => {
  if (ownerName.value) return ownerName.value
  if (currentTree.value?.ownerName) return currentTree.value.ownerName
  return '—'
})

const dateCalendarLabel = computed(() =>
  currentTree.value?.dateCalendar === 'lunar' ? '默认农历' : '默认公历',
)

const marriagePolicyLabel = computed(() =>
  normalizeMarriagePolicy(currentTree.value?.marriagePolicy) === 'monogamy'
    ? '仅一段存续'
    : '多段婚姻并存',
)

async function loadOwnerInfo() {
  if (!props.treeId || !isEditor.value) {
    ownerName.value = ''
    return
  }
  ownerLoading.value = true
  try {
    const cached = currentTree.value?.ownerName
    if (cached) ownerName.value = cached
    const data = await getTreeOwner(props.treeId)
    const name = data?.ownerEmail || data?.ownerName || ''
    ownerName.value = name || cached || ''
    if (name) treeListStore.setOwnerName(props.treeId, name)
  } catch {
    // 已有缓存名则保留；否则显示 —
  } finally {
    ownerLoading.value = false
  }
}

/**
 * 邀请前拦截：树里有 error 就不能邀请。
 *
 * 规则只在一处维护（validateFamilyData）。这里只算错误数量并禁按钮，
 * 明细不铺在邀请面板里——点「查看详情」复用数据健康中心，
 * 避免同一套问题在两处各写一份排版。
 */
const inviteBlockedIssues = ref([])
const healthVisible = ref(false)

function refreshInviteGuard() {
  if (isEditor.value || !props.treeId) {
    inviteBlockedIssues.value = []
    return
  }
  inviteBlockedIssues.value = validateTree(props.treeId).errors
}

/** 打开数据健康中心查看明细（只读：被查看的树未必是当前画布里的树） */
function openHealthChecks() {
  healthVisible.value = true
}

// 健康中心关掉后重算一次：用户可能顺手改了数据，回到面板应看到最新错误数
watch(healthVisible, (visible) => {
  if (!visible) refreshInviteGuard()
})

/** 打开审合面板：先关掉本弹窗，避免两层遮罩叠加 */
function openReview() {
  // 发布只认激活树；非激活树先切过去，避免写 A 推 B
  if (props.treeId && props.treeId !== treeListStore.activeTreeId) {
    treeListStore.switchTree(props.treeId)
  }
  reviewStore.open(props.treeId)
  emit('update:modelValue', false)
}

// ── 协作 ─────────────────────────────────────────────────────
const creating = ref(false)
const lastCreatedUrl = ref('')
const collabLoading = ref(false)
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

async function reloadCollab() {
  if (!props.treeId) return
  collabLoading.value = true
  try {
    // listInvites 仅 owner；editor 只拉协作者名单，避免 403
    if (isEditor.value) {
      invites.value = []
      collaborators.value = await listCollaborators(props.treeId)
    } else {
      const [inv, cols] = await Promise.all([
        listInvites(props.treeId),
        listCollaborators(props.treeId),
      ])
      invites.value = inv
      collaborators.value = cols
    }
  } catch (e) {
    ElMessage.error('加载协作信息失败：' + (e?.message ?? ''))
  } finally {
    collabLoading.value = false
  }
}

async function handleCreateInvite() {
  // 入口拦截：错误未修正就不允许生成邀请，避免协作者继承脏数据。
  // 服务端 invite-tree 只认「是 owner」，不知道树有没有错，所以必须在这里挡。
  refreshInviteGuard()
  if (inviteBlockedIssues.value.length) {
    ElMessage.warning(`族谱有 ${inviteBlockedIssues.value.length} 个错误，修正后才能邀请协作`)
    return
  }
  creating.value = true
  try {
    const data = await createInvite(props.treeId)
    lastCreatedUrl.value =
      data.url?.startsWith('http') ? data.url : inviteUrl(data.token)
    await reloadCollab()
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

async function handleRevokeInvite(inv) {
  try {
    await ElMessageBox.confirm('撤销后此链接将立即失效，确认？', '撤销邀请', {
      confirmButtonText: '撤销',
      cancelButtonText: '取消',
      type: 'warning',
    })
    revokingId.value = inv.id
    await revokeInvite(inv.id)
    if (lastCreatedUrl.value.includes(inv.token)) lastCreatedUrl.value = ''
    await reloadCollab()
    ElMessage.success('邀请已撤销')
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('撤销失败：' + (e?.message ?? ''))
  } finally {
    revokingId.value = null
  }
}

async function handleRemoveCollaborator(c) {
  try {
    await ElMessageBox.confirm(
      `确认移除协作者「${c.email || c.userId}」？对方本地数据将在下次同步时清除。`,
      '移除协作者',
      { confirmButtonText: '移除', cancelButtonText: '取消', type: 'warning' },
    )
    removingId.value = c.userId
    await removeCollaborator(props.treeId, c.userId)
    await reloadCollab()
    ElMessage.success('已移除协作者')
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('移除失败：' + (e?.message ?? ''))
  } finally {
    removingId.value = null
  }
}

// ── 分享 ─────────────────────────────────────────────────────
const shareInfo = ref(null)
/** 永久有效的 UI 哨兵值（不能用 null，否则 el-radio 会触发 label-as-value 废弃警告） */
const EXPIRES_FOREVER = 0
const newExpiresIn = ref(30)
const DEFAULT_HIDDEN_FIELDS = ['phones', 'birthStatus']
const newHiddenFields = ref([...DEFAULT_HIDDEN_FIELDS])
const newPassword = ref('')
const shareLoading = ref(false)
const shareGenerating = ref(false)
const shareRevoking = ref(false)

const shareUrl = computed(() =>
  shareInfo.value?.token ? `${window.location.origin}/share/${shareInfo.value.token}` : '',
)

const shareExpiryLabel = computed(() => {
  if (!shareInfo.value?.expiresAt) return '永久有效'
  const d = new Date(shareInfo.value.expiresAt)
  if (d < new Date()) return '已过期'
  const days = Math.ceil((d - Date.now()) / 86400000)
  return `${days} 天后到期（${d.toLocaleDateString('zh-CN')}）`
})

const shareHiddenLabel = computed(() => {
  const MAP = {
    phones: '手机号',
    birthDate: '出生日期',
    deathDate: '去世日期',
    avatar: '头像',
    notes: '备注',
    birthStatus: '出身',
  }
  return (shareInfo.value?.hiddenFields ?? []).map((f) => MAP[f] ?? f).join('、')
})

const shareLastAccessLabel = computed(() => {
  if (!shareInfo.value?.lastAccessedAt) return '暂无'
  return new Date(shareInfo.value.lastAccessedAt).toLocaleString('zh-CN')
})

async function reloadShare() {
  if (!props.treeId) return
  shareInfo.value = null
  newExpiresIn.value = 30
  newHiddenFields.value = [...DEFAULT_HIDDEN_FIELDS]
  newPassword.value = ''
  shareLoading.value = true
  try {
    shareInfo.value = await getShareToken(props.treeId)
  } catch {
    shareInfo.value = null
  } finally {
    shareLoading.value = false
  }
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text)
  const buffer = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function assertTreeHasMembers() {
  try {
    const raw = localStorage.getItem(`zu_pu_tree_${props.treeId}`)
    const data = raw ? JSON.parse(raw) : null
    if (!data?.members?.length) {
      ElMessage.warning('族谱还没有成员，添加后再分享吧')
      return false
    }
  } catch {
    ElMessage.warning('族谱还没有成员，添加后再分享吧')
    return false
  }
  return true
}

async function handleGenerateShare() {
  if (!assertTreeHasMembers()) return
  const expiresInDays = newExpiresIn.value === EXPIRES_FOREVER ? null : newExpiresIn.value
  if (expiresInDays == null) {
    try {
      await ElMessageBox.confirm(
        '永久有效的链接一旦泄露可长期访问，确认继续？建议改用有限期。',
        '永久分享确认',
        { confirmButtonText: '仍用永久', cancelButtonText: '返回修改', type: 'warning' },
      )
    } catch {
      return
    }
  }
  if (newPassword.value && newPassword.value.length < 6) {
    ElMessage.warning('访问密码至少 6 位')
    return
  }

  shareGenerating.value = true
  try {
    const passwordHash = newPassword.value ? await sha256Hex(newPassword.value) : null
    const token = await generateShareToken(
      props.treeId,
      expiresInDays,
      newHiddenFields.value,
      passwordHash,
    )
    shareInfo.value = {
      token,
      expiresAt: expiresInDays
        ? new Date(Date.now() + expiresInDays * 86400000).toISOString()
        : null,
      hiddenFields: [...newHiddenFields.value],
      hasPassword: Boolean(passwordHash),
      accessCount: 0,
      lastAccessedAt: null,
    }
    newPassword.value = ''
  } catch (e) {
    ElMessage.error('生成链接失败：' + (e.message ?? '未知错误'))
  } finally {
    shareGenerating.value = false
  }
}

async function handleRevokeShare() {
  try {
    await ElMessageBox.confirm('撤销后此链接将立即失效，确认？', '撤销分享', {
      confirmButtonText: '撤销',
      cancelButtonText: '取消',
      type: 'warning',
    })
    shareRevoking.value = true
    await revokeShareToken(props.treeId)
    shareInfo.value = null
    ElMessage.success('分享链接已撤销')
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('撤销失败：' + (e.message ?? ''))
  } finally {
    shareRevoking.value = false
  }
}

async function copyShareLink() {
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    ElMessage.success('链接已复制')
  } catch {
    ElMessage.warning('复制失败，请手动复制')
  }
}

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    activeTab.value = props.initialTab === 'share' && !isEditor.value ? 'share' : 'collab'
    lastCreatedUrl.value = ''
    refreshInviteGuard()
    reloadCollab()
    if (isEditor.value) loadOwnerInfo()
    else reloadShare()
  },
)
</script>

<style scoped>
.sc-tabs {
  margin: -6px 0 12px;
}
.sc-pane {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 120px;
}
.sc-info {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sc-info-row {
  display: flex;
  align-items: baseline;
  gap: 12px;
  font-size: 13px;
  line-height: 1.45;
}
.sc-info-row dt {
  flex-shrink: 0;
  width: 4.5em;
  color: var(--gm-text-muted);
  font-weight: 400;
}
.sc-info-row dd {
  margin: 0;
  color: var(--gm-text-primary);
  word-break: break-word;
}
.sc-tip {
  font-size: 13px;
  color: var(--gm-text-muted);
  margin: 0;
  line-height: 1.6;
}
.sc-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sc-section-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--gm-ink, #3a3832);
  letter-spacing: 0.02em;
}
/* 需要解释的功能点才挂这个 ! 图标，说明放在 hover 里，不占版面 */
.sc-help-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid rgba(122, 116, 104, 0.45);
  color: var(--gm-text-muted);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  cursor: help;
}
.sc-gen-btn {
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
.sc-gen-btn:hover:not(:disabled) {
  background: #3d6849;
}
.sc-gen-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.sc-gen-btn--secondary {
  margin-top: 4px;
  background: #f6f0e8;
  color: #6a5b48;
  border: 1px solid #dbc9b1;
}
.sc-gen-btn--secondary:hover:not(:disabled) {
  background: #efe6da;
}
.sc-url-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.sc-url-input {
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
.sc-copy-btn {
  padding: 6px 14px;
  background: #4a7c57;
  color: #fff;
  border: none;
  border-radius: 7px;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.sc-copy-btn:hover {
  background: #3d6849;
}
.sc-muted {
  font-size: 12px;
  color: var(--gm-text-muted);
}

/* ── 邀请前拦截提示 ─────────────────────────────────────── */
.sc-blocked {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 10px 12px;
  margin-bottom: 2px;
  border-radius: 8px;
  background: rgba(253, 232, 232, 0.7);
  border: 1px solid rgba(192, 57, 43, 0.28);
}
.sc-blocked-row {
  display: flex;
  align-items: center;
  gap: 7px;
}
.sc-blocked-icon {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: rgba(192, 57, 43, 0.14);
  color: #c0392b;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
.sc-blocked-text {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  color: #c0392b;
  line-height: 1.5;
}
.sc-blocked-link {
  flex-shrink: 0;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  color: #c0392b;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.sc-blocked-link:hover {
  opacity: 0.75;
}
.sc-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 160px;
  overflow-y: auto;
}
.sc-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: rgba(245, 243, 238, 0.6);
  border: 1px solid rgba(200, 196, 188, 0.5);
  border-radius: 7px;
}
.sc-item-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}
.sc-item-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}
.sc-email {
  font-size: 12px;
  color: var(--gm-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-item-meta {
  font-size: 11px;
  color: var(--gm-text-muted);
}
.sc-badge {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 8px;
  flex-shrink: 0;
  background: rgba(74, 124, 87, 0.12);
  color: #4a7c57;
  border: 1px solid rgba(74, 124, 87, 0.25);
}
.sc-text-btn {
  background: none;
  border: none;
  padding: 2px 4px;
  font-size: 12px;
  color: #4a7c57;
  cursor: pointer;
}
.sc-text-btn:hover:not(:disabled) {
  text-decoration: underline;
}
.sc-text-btn.danger {
  color: #c0392b;
}
.sc-text-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.share-meta {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  background: rgba(245, 243, 238, 0.6);
  border-radius: 7px;
  border: 1px solid rgba(200, 196, 188, 0.5);
}
.share-meta-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.share-meta-k {
  color: var(--gm-text-muted);
  flex-shrink: 0;
  min-width: 40px;
}
.share-meta-v {
  color: var(--gm-text-primary);
}
.share-meta-hidden {
  color: #c0752e;
}
.share-config-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13px;
}
.share-cfg-label {
  font-size: 12px;
  color: var(--gm-text-muted);
  min-width: 52px;
}
.share-checks {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.share-password-input {
  width: 100%;
  height: 34px;
  border-radius: 8px;
  border: 1px solid rgba(200, 196, 188, 0.9);
  background: #fff;
  color: var(--gm-text-primary);
  padding: 0 10px;
}
.share-privacy-hint {
  margin: -4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: #b87a2a;
}
.share-revoke-btn {
  align-self: flex-start;
  padding: 4px 10px;
  background: none;
  border: 1px solid rgba(220, 60, 60, 0.35);
  color: #c0392b;
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.12s;
}
.share-revoke-btn:hover:not(:disabled) {
  background: rgba(220, 60, 60, 0.08);
}
.share-revoke-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
