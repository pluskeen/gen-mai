<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="v => emit('update:modelValue', v)"
    title="只读分享链接"
    width="400px"
    align-center
  >
    <div class="share-dialog-body">
      <p class="share-tree-name">「{{ treeName }}」</p>

      <div v-if="shareLoading" class="share-loading">加载中…</div>

      <template v-else-if="shareInfo">
        <p class="share-tip">任何持有链接的人均可查看此族谱（只读，无法编辑）。</p>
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
        <div class="share-url-row">
          <input
            class="share-url-input"
            readonly
            :value="shareUrl"
            @focus="e => e.target.select()"
          />
          <button class="share-copy-btn" @click="copyShareLink">复制</button>
        </div>
        <button class="share-revoke-btn" :disabled="shareRevoking" @click="handleRevokeToken">
          {{ shareRevoking ? '撤销中…' : '撤销分享' }}
        </button>
        <button class="share-gen-btn share-gen-btn--secondary" :disabled="shareGenerating" @click="shareInfo = null">
          重新生成配置
        </button>
      </template>

      <template v-else>
        <p class="share-tip">生成一个只读链接，任何人都可以通过链接查看此族谱，无法编辑。</p>
        <div class="share-config-row">
          <span class="share-cfg-label">有效期</span>
          <el-radio-group v-model="newExpiresIn" size="small">
            <el-radio-button :value="7">7 天</el-radio-button>
            <el-radio-button :value="30">30 天</el-radio-button>
            <el-radio-button :value="90">90 天</el-radio-button>
            <el-radio-button :value="null">永久</el-radio-button>
          </el-radio-group>
        </div>
        <div class="share-config-row">
          <span class="share-cfg-label">隐藏字段</span>
          <div class="share-checks">
            <el-checkbox v-model="newHiddenFields" value="phones">手机号</el-checkbox>
            <el-checkbox v-model="newHiddenFields" value="birthDate">出生日期</el-checkbox>
            <el-checkbox v-model="newHiddenFields" value="deathDate">去世日期</el-checkbox>
            <el-checkbox v-model="newHiddenFields" value="avatar">头像</el-checkbox>
            <el-checkbox v-model="newHiddenFields" value="notes">备注</el-checkbox>
            <el-checkbox v-model="newHiddenFields" value="birthStatus">出身（嫡庶 / 非婚生）</el-checkbox>
          </div>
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
        <p v-if="!newPassword" class="share-privacy-hint">未设置密码时，任何拿到链接的人都能查看。</p>
        <button class="share-gen-btn" :disabled="shareGenerating" @click="handleGenerateToken">
          {{ shareGenerating ? '生成中…' : '生成分享链接' }}
        </button>
      </template>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { generateShareToken, getShareToken, revokeShareToken } from '../../services/syncService'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  treeId:     { type: String,  default: null },
  treeName:   { type: String,  default: '' },
})
const emit = defineEmits(['update:modelValue'])

const shareInfo       = ref(null)   // { token, expiresAt, hiddenFields } | null
const newExpiresIn    = ref(30)     // null | 7 | 30 | 90；默认 30 天
const DEFAULT_HIDDEN_FIELDS = ['phones', 'birthStatus']
const newHiddenFields = ref([...DEFAULT_HIDDEN_FIELDS])
const newPassword     = ref('')
const shareLoading    = ref(false)
const shareGenerating = ref(false)
const shareRevoking   = ref(false)

const shareUrl = computed(() =>
  shareInfo.value?.token ? `${window.location.origin}/share/${shareInfo.value.token}` : ''
)

const shareExpiryLabel = computed(() => {
  if (!shareInfo.value?.expiresAt) return '永久有效'
  const d = new Date(shareInfo.value.expiresAt)
  if (d < new Date()) return '已过期'
  const days = Math.ceil((d - new Date()) / 86400000)
  return `${days} 天后到期（${d.toLocaleDateString('zh-CN')}）`
})

const shareHiddenLabel = computed(() => {
  const MAP = { phones: '手机号', birthDate: '出生日期', deathDate: '去世日期', avatar: '头像', notes: '备注', birthStatus: '出身' }
  return (shareInfo.value?.hiddenFields ?? []).map(f => MAP[f] ?? f).join('、')
})

const shareLastAccessLabel = computed(() => {
  if (!shareInfo.value?.lastAccessedAt) return '暂无'
  return new Date(shareInfo.value.lastAccessedAt).toLocaleString('zh-CN')
})

watch(() => props.modelValue, async visible => {
  if (!visible) return
  shareInfo.value       = null
  newExpiresIn.value    = 30
  newHiddenFields.value = [...DEFAULT_HIDDEN_FIELDS]
  newPassword.value     = ''
  shareLoading.value    = true
  try {
    shareInfo.value = await getShareToken(props.treeId)
  } catch {
    shareInfo.value = null
  } finally {
    shareLoading.value = false
  }
})

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text)
  const buffer = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join('')
}

async function handleGenerateToken() {
  if (newExpiresIn.value === null) {
    try {
      await ElMessageBox.confirm(
        '永久有效的链接一旦泄露可长期访问，确认继续？建议改用有限期。',
        '永久分享确认',
        { confirmButtonText: '仍用永久', cancelButtonText: '返回修改', type: 'warning' }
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
      newExpiresIn.value,
      newHiddenFields.value,
      passwordHash
    )
    shareInfo.value = {
      token,
      expiresAt:    newExpiresIn.value
        ? new Date(Date.now() + newExpiresIn.value * 86400000).toISOString()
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

async function handleRevokeToken() {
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
</script>

<style scoped>
.share-dialog-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.share-tree-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--gm-text-primary);
  margin: 0;
}
.share-tip {
  font-size: 13px;
  color: var(--gm-text-muted);
  margin: 0;
  line-height: 1.6;
}
.share-privacy-hint {
  margin: -4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: #b87a2a;
}
.share-loading {
  font-size: 13px;
  color: var(--gm-text-muted);
}
.share-url-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.share-url-input {
  flex: 1;
  font-size: 12px;
  padding: 6px 10px;
  border: 1px solid rgba(200,196,188,0.8);
  border-radius: 7px;
  background: rgba(245,243,238,0.8);
  color: var(--gm-text-primary);
  outline: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.share-copy-btn {
  padding: 6px 14px;
  background: #4a7c57;
  color: #fff;
  border: none;
  border-radius: 7px;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s;
}
.share-copy-btn:hover { background: #3d6849; }
.share-gen-btn {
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
.share-gen-btn:hover:not(:disabled) { background: #3d6849; }
.share-gen-btn:disabled { opacity: 0.6; cursor: not-allowed; }
.share-gen-btn--secondary {
  margin-top: 8px;
  background: #f6f0e8;
  color: #6a5b48;
  border: 1px solid #dbc9b1;
}
.share-revoke-btn {
  align-self: flex-start;
  padding: 4px 10px;
  background: none;
  border: 1px solid rgba(220,60,60,0.35);
  color: #c0392b;
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.12s;
}
.share-revoke-btn:hover:not(:disabled) { background: rgba(220,60,60,0.08); }
.share-revoke-btn:disabled { opacity: 0.5; cursor: not-allowed; }

/* 分享配置区 */
.share-meta {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  background: rgba(245,243,238,0.6);
  border-radius: 7px;
  border: 1px solid rgba(200,196,188,0.5);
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
.share-meta-v { color: var(--gm-text-primary); }
.share-meta-hidden { color: #c0752e; }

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
  border: 1px solid rgba(200,196,188,0.9);
  background: #fff;
  color: var(--gm-text-primary);
  padding: 0 10px;
}
</style>
