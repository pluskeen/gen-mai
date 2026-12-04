<template>
  <el-dialog
    :model-value="modelValue"
    title="账户设置"
    width="360px"
    align-center
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="resetSettings"
  >
    <el-tabs v-model="settingsTab">
      <el-tab-pane label="昵称" name="nickname" />
      <el-tab-pane label="修改密码" name="password" />
      <el-tab-pane label="注销账号" name="delete" />
    </el-tabs>

    <!-- 昵称 -->
    <el-form v-if="settingsTab === 'nickname'" style="margin-top:16px">
      <el-form-item label="邮箱">
        <el-input :value="authStore.userEmail" disabled />
      </el-form-item>
      <el-form-item label="昵称">
        <el-input v-model="settingsForm.nickname" placeholder="设置显示昵称" maxlength="20" show-word-limit />
      </el-form-item>
    </el-form>

    <!-- 修改密码 -->
    <el-form v-else-if="settingsTab === 'password'" style="margin-top:16px">
      <el-form-item label="当前密码">
        <el-input
          v-model="settingsForm.currentPassword"
          type="password"
          placeholder="验证身份"
          show-password
          autocomplete="current-password"
        />
      </el-form-item>
      <el-form-item label="新密码">
        <el-input
          v-model="settingsForm.newPassword"
          type="password"
          placeholder="至少 6 位"
          show-password
          autocomplete="new-password"
        />
      </el-form-item>
      <el-form-item label="确认密码">
        <el-input
          v-model="settingsForm.confirmPassword"
          type="password"
          placeholder="再次输入"
          show-password
          autocomplete="new-password"
        />
      </el-form-item>
    </el-form>

    <!-- 注销账号 -->
    <div v-else class="delete-account-panel">
      <p class="delete-warning">此操作将永久删除你的账号以及云端与本机所有族谱数据，不可恢复。</p>
      <el-form label-position="top">
        <el-form-item label="当前密码">
          <el-input
            v-model="settingsForm.deletePassword"
            type="password"
            placeholder="输入当前密码以确认"
            show-password
            autocomplete="current-password"
          />
        </el-form-item>
        <el-form-item :label="`输入邮箱 ${authStore.userEmail} 以确认`">
          <el-input
            v-model="settingsForm.deleteEmailConfirm"
            type="email"
            placeholder="输入完整邮箱"
            autocomplete="off"
          />
        </el-form-item>
      </el-form>
      <button class="delete-confirm-btn" :disabled="settingsSubmitting" @click="handleDeleteAccount">
        {{ settingsSubmitting ? '删除中…' : '确认注销账号' }}
      </button>
    </div>

    <div v-if="settingsError" class="form-error">{{ settingsError }}</div>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button
        v-if="settingsTab !== 'delete'"
        type="primary"
        :loading="settingsSubmitting"
        @click="handleSettingsSave"
      >保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import { reactive, ref, watch } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import { useTreeListStore } from '../../stores/treeListStore'
import { useTreeStore } from '../../stores/treeStore'

defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])

const authStore = useAuthStore()
const treeListStore = useTreeListStore()
const treeStore = useTreeStore()

const settingsTab        = ref('nickname')
const settingsSubmitting = ref(false)
const settingsError      = ref('')
const settingsForm = reactive({
  nickname: '',
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
  deletePassword: '',
  deleteEmailConfirm: '',
})

function resetSettings() {
  settingsTab.value        = 'nickname'
  settingsError.value      = ''
  settingsSubmitting.value = false
  settingsForm.nickname           = authStore.nickname
  settingsForm.currentPassword    = ''
  settingsForm.newPassword        = ''
  settingsForm.confirmPassword    = ''
  settingsForm.deletePassword     = ''
  settingsForm.deleteEmailConfirm = ''
}

watch(() => authStore.nickname, (v) => { settingsForm.nickname = v }, { immediate: true })

async function handleSettingsSave() {
  settingsError.value = ''
  settingsSubmitting.value = true
  try {
    if (settingsTab.value === 'nickname') {
      await authStore.updateNickname(settingsForm.nickname)
      ElMessage.success('昵称已更新')
      emit('update:modelValue', false)
    } else {
      if (!settingsForm.currentPassword) {
        settingsError.value = '请输入当前密码'
        return
      }
      if (settingsForm.newPassword.length < 6) {
        settingsError.value = '新密码至少 6 位'
        return
      }
      if (settingsForm.newPassword !== settingsForm.confirmPassword) {
        settingsError.value = '两次新密码不一致'
        return
      }
      await authStore.reauthenticate(settingsForm.currentPassword)
      await authStore.updatePassword(settingsForm.newPassword)
      ElMessage.success('密码已修改')
      emit('update:modelValue', false)
    }
  } catch (e) {
    settingsError.value = e.message ?? '操作失败'
  } finally {
    settingsSubmitting.value = false
  }
}

async function handleDeleteAccount() {
  settingsError.value = ''
  if (!settingsForm.deletePassword) {
    settingsError.value = '请输入当前密码'
    return
  }
  if (settingsForm.deleteEmailConfirm.trim().toLowerCase() !== authStore.userEmail.toLowerCase()) {
    settingsError.value = '邮箱确认不正确'
    return
  }
  try {
    await ElMessageBox.confirm(
      '确认后将永久删除账号与全部族谱数据（云端 + 本机），且不可恢复。',
      '注销账号',
      {
        confirmButtonText: '确认注销',
        cancelButtonText: '取消',
        type: 'error',
        confirmButtonClass: 'el-button--danger',
      }
    )
    settingsSubmitting.value = true
    await authStore.reauthenticate(settingsForm.deletePassword)
    await authStore.deleteAccount()
    treeListStore.resetAll()
    treeStore.members.splice(0)
    treeStore.relationships.splice(0)
    treeStore.currentMember = null
    const id = treeListStore.createTree('默认家谱')
    treeListStore.switchTree(id)
    emit('update:modelValue', false)
    ElMessage.success('账号已注销，云端与本机数据已全部删除')
  } catch (e) {
    if (e !== 'cancel') {
      settingsError.value = e.message ?? '注销失败'
    }
  } finally {
    settingsSubmitting.value = false
  }
}

</script>

<style scoped>
.form-error { color: #e74c3c; font-size: 13px; margin-top: 8px; }

.delete-account-panel {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.delete-warning {
  font-size: 13px;
  color: #c0392b;
  line-height: 1.6;
  margin: 0;
  padding: 10px 12px;
  background: rgba(220,60,60,0.06);
  border-radius: 7px;
  border: 1px solid rgba(220,60,60,0.2);
}
.delete-confirm-btn {
  align-self: flex-start;
  padding: 7px 18px;
  background: #c0392b;
  color: #fff;
  border: none;
  border-radius: 7px;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.12s;
}
.delete-confirm-btn:hover:not(:disabled) { background: #962d22; }
.delete-confirm-btn:disabled { opacity: 0.6; cursor: not-allowed; }
</style>
