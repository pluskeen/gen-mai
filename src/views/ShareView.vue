<template>
  <div class="share-page">
    <!-- 加载中 -->
    <div v-if="state === 'loading'" class="share-center">
      <div class="share-spinner"></div>
      <p>加载中…</p>
    </div>

    <!-- 链接无效 -->
    <div v-else-if="state === 'error'" class="share-center">
      <div class="share-error-icon">🔗</div>
      <p class="share-error-title">链接无效或已被撤销</p>
      <p class="share-error-sub">请向族谱所有者重新获取分享链接。</p>
    </div>

    <!-- 链接已过期 -->
    <div v-else-if="state === 'expired'" class="share-center">
      <div class="share-error-icon">⏰</div>
      <p class="share-error-title">分享链接已过期</p>
      <p class="share-error-sub">请向族谱所有者重新获取分享链接。</p>
    </div>

    <!-- 需要密码 -->
    <div v-else-if="state === 'password'" class="share-center">
      <div class="share-error-icon">🔒</div>
      <p class="share-error-title">请输入访问密码</p>
      <p class="share-error-sub">该链接已开启密码保护。</p>
      <div class="share-password-row">
        <input
          v-model="sharePassword"
          class="share-password-input"
          type="password"
          maxlength="32"
          placeholder="输入访问密码"
          @keydown.enter="loadSharedTree"
        />
        <button class="share-password-btn" @click="loadSharedTree">进入</button>
      </div>
      <p v-if="passwordError" class="share-password-error">{{ passwordError }}</p>
    </div>

    <!-- 密码封禁 -->
    <div v-else-if="state === 'blocked'" class="share-center">
      <div class="share-error-icon">⛔</div>
      <p class="share-error-title">尝试过于频繁</p>
      <p class="share-error-sub">密码连续错误次数过多，请 5 分钟后重试。</p>
    </div>

    <!-- 只读视图 -->
    <template v-else>
      <!-- 顶部信息条 -->
      <div class="share-header">
        <span class="sh-icon">🌳</span>
        <span class="sh-name">{{ treeName }}</span>
        <span class="sh-badge">只读</span>
        <span v-if="hiddenFields.length" class="sh-badge sh-badge--masked" :title="maskedLabel">
          🔒 已脱敏
        </span>
      </div>

      <!-- 族谱画布 -->
      <FamilyTree
        ref="familyTreeRef"
        :members="members"
        :relationships="relationships"
        :current-member="currentMember"
        :readonly="true"
        :layout-mode="viewSchemeStore.currentScheme.layoutMode"
        :edge-style="viewSchemeStore.currentScheme.edgeStyle"
        :density="viewSchemeStore.currentScheme.density"
        :edge-theme="viewSchemeStore.currentScheme.edgeTheme"
        :chrome="viewSchemeStore.currentScheme.chrome"
        :branch-mode="viewSchemeStore.currentScheme.branchMode"
        :kinship-mode="treeStore.kinshipMode"
        :show-sensitive-tags="shouldShowSensitiveTags(hiddenFields)"
        @member-click="m => currentMember = m"
      />

      <!-- 悬浮工具 -->
      <ZoomControls
        :scale="treeZoom"
        @zoom-in="familyTreeRef?.zoomIn()"
        @zoom-out="familyTreeRef?.zoomOut()"
        @reset-view="familyTreeRef?.resetView()"
        @fit-view="familyTreeRef?.fitView()"
      />

      <StatsPanel :members="members" :relationships="relationships" />
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import FamilyTree from '../components/FamilyTree.vue'
import StatsPanel from '../components/panels/StatsPanel.vue'
import ZoomControls from '../components/controls/ZoomControls.vue'
import { normalizeUnionData } from '../domain/unionAttrs'
import { getTreeByShareToken } from '../services/syncService'
import { useTreeStore } from '../stores/treeStore'
import { useViewSchemeStore } from '../stores/viewSchemeStore'
import { shouldShowSensitiveTags } from '../utils/posterPrivacy'

const route = useRoute()
const treeStore = useTreeStore()
const viewSchemeStore = useViewSchemeStore()

const state         = ref('loading')   // 'loading' | 'ready' | 'error' | 'expired' | 'password' | 'blocked'
const treeName      = ref('')
const hiddenFields  = ref([])
const members       = ref([])
const relationships = ref([])
const currentMember = ref(null)
const familyTreeRef = ref(null)
const sharePassword = ref('')
const passwordError = ref('')

const treeZoom = computed(() => familyTreeRef.value?.currentZoom ?? 1)

const FIELD_NAMES = { phones: '手机号', birthDate: '出生日期', deathDate: '去世日期', avatar: '头像', notes: '备注', birthStatus: '出身' }
const maskedLabel = computed(() =>
  '已隐藏：' + hiddenFields.value.map(f => FIELD_NAMES[f] ?? f).join('、')
)

async function loadSharedTree() {
  const token = route.params.token
  try {
    const data = await getTreeByShareToken(token, sharePassword.value)
    treeName.value      = data.name
    hiddenFields.value  = data.hiddenFields ?? []
    members.value       = data.members
    relationships.value = normalizeUnionData(data.relationships).relationships
    treeStore.setKinshipMode(data.kinshipMode ?? 'default')
    state.value         = 'ready'
    passwordError.value = ''
    await nextTick()
    familyTreeRef.value?.fitView()
  } catch (e) {
    const msg = e?.message ?? ''
    if (msg.includes('过期')) {
      state.value = 'expired'
      return
    }
    if (msg.includes('访问密码') || msg.includes('需要访问密码')) {
      state.value = 'password'
      passwordError.value = msg.includes('错误') ? '密码错误，请重试。' : ''
      return
    }
    if (msg.includes('次数过多')) {
      state.value = 'blocked'
      return
    }
    state.value = 'error'
  }
}

onMounted(async () => {
  await loadSharedTree()
})
</script>

<style scoped>
.share-page {
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background-color: var(--gm-canvas, #e4ddd0);
  background-image:
    radial-gradient(ellipse 120% 80% at 50% 0%, rgba(255, 250, 240, 0.45), transparent 55%),
    radial-gradient(ellipse 90% 70% at 80% 100%, rgba(160, 140, 110, 0.08), transparent 50%);
  position: relative;
}

/* 加载/错误居中 */
.share-center {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 12px;
  color: var(--gm-text-muted, #888);
}
.share-spinner {
  width: 36px; height: 36px;
  border: 3px solid rgba(74,124,87,0.2);
  border-top-color: #4a7c57;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.share-error-icon { font-size: 48px; }
.share-error-title { font-size: 16px; font-weight: 600; color: var(--gm-text-primary, #333); margin: 0; }
.share-error-sub   { font-size: 13px; color: var(--gm-text-muted, #999); margin: 0; }

.share-password-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.share-password-input {
  width: 220px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid rgba(200, 196, 188, 0.9);
  background: #fff;
  padding: 0 10px;
}

.share-password-btn {
  height: 34px;
  border: none;
  border-radius: 8px;
  background: #4a7c57;
  color: #fff;
  padding: 0 12px;
  cursor: pointer;
}

.share-password-error {
  margin: 0;
  color: #c0392b;
  font-size: 12px;
}

/* 顶部信息条 */
.share-header {
  position: fixed;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 16px;
  background: var(--gm-panel-bg, rgba(255,255,255,0.85));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(200, 196, 188, 0.6);
  border-radius: 10px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.08);
  z-index: 10;
  pointer-events: none;
  white-space: nowrap;
}
.sh-icon { font-size: 16px; }
.sh-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--gm-text-primary, #333);
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sh-badge {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 10px;
  background: rgba(74,124,87,0.12);
  color: #4a7c57;
  border: 1px solid rgba(74,124,87,0.25);
}
.sh-badge--masked {
  background: rgba(230,126,34,0.1);
  color: #c0752e;
  border-color: rgba(230,126,34,0.3);
}
</style>
