<template>
  <el-dialog
    :model-value="modelValue"
    title="管理婚姻"
    width="640px"
    align-center
    draggable
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="closeForm"
  >
    <div v-if="member" class="mm-body">
      <div class="mm-anchor">
        <el-avatar :size="30" :src="member.avatar || ''">{{ member.name?.charAt(0) }}</el-avatar>
        <span class="mm-anchor-name">{{ member.name }}</span>
        <span class="mm-anchor-gender">（{{ member.gender === Gender.MALE ? '男' : '女' }}）</span>
        <el-button v-if="!member.isSpouseMember" type="primary" size="small" class="mm-add" @click="openAdd">新增婚姻 / 伴侣</el-button>
      </div>

      <div v-if="marriages.length === 0" class="mm-empty">暂无婚姻记录</div>
      <div v-else class="mm-list">
        <div v-for="(m, idx) in marriages" :key="m.id" class="mm-row">
          <span class="mm-num">{{ m.ordinalText }}</span>
          <el-avatar :size="28">{{ m.spouseName.charAt(0) }}</el-avatar>
          <div class="mm-info">
            <span class="mm-name">{{ m.spouseName }}</span>
            <span v-if="m.divorceText" class="mm-sub">离婚：{{ m.divorceText }}</span>
          </div>
          <el-tag :type="tagType(m)" size="small">{{ statusLabel(m) }}</el-tag>
          <el-button-group size="small">
            <el-button :disabled="idx === 0" title="上移" @click="moveMarriage(m.id, 'up')">&#8593;</el-button>
            <el-button :disabled="idx === marriages.length - 1" title="下移" @click="moveMarriage(m.id, 'down')">&#8595;</el-button>
          </el-button-group>
          <el-button size="small" @click="openEdit(m)">修改</el-button>
        </div>
      </div>
    </div>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>

  <MarriageFormDialog
    v-model="formVisible"
    :member="member"
    :marriage="editingMarriage"
  />
</template>

<script setup>
import { ref } from 'vue'
import { Gender } from '../../config/relationTypes'
import { useMarriageManager } from '../../composables/useMarriageManager'
import MarriageFormDialog from './MarriageFormDialog.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  member: { type: Object, default: null },
})
defineEmits(['update:modelValue'])

const { marriages, moveMarriage } = useMarriageManager({ getAnchorMember: () => props.member })

const formVisible = ref(false)
const editingMarriage = ref(null)

function openAdd() {
  editingMarriage.value = null
  formVisible.value = true
}
function openEdit(m) {
  editingMarriage.value = m
  formVisible.value = true
}
function closeForm() {
  formVisible.value = false
}

const statusLabel = (m) => (m.isPartner ? '非婚伴侣' : m.isActive ? '婚姻存续' : '已离婚')
const tagType = (m) => (m.isPartner ? 'warning' : m.isActive ? 'success' : 'info')
</script>

<style scoped>
.mm-body { padding: 4px 0; }
.mm-anchor {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: rgba(92, 122, 78, 0.07);
  border-radius: 8px;
  margin-bottom: 14px;
}
.mm-anchor-name { font-weight: 600; font-size: 14px; }
.mm-anchor-gender { font-size: 12px; color: var(--gm-text-muted, #888); }
.mm-add { margin-left: auto; }
.mm-empty { color: #aaa; text-align: center; padding: 28px 0; font-size: 14px; }
.mm-list {
  border: 1px solid rgba(200, 196, 188, 0.5);
  border-radius: 8px;
  overflow: hidden;
}
.mm-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid rgba(200, 196, 188, 0.3);
}
.mm-row:first-child { border-top: none; }
.mm-num { font-size: 12px; font-weight: 600; color: var(--gm-text-muted, #888); min-width: 40px; }
.mm-info { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.mm-name { font-size: 14px; color: #333; }
.mm-sub { font-size: 12px; color: var(--gm-text-muted, #888); }
</style>
