<template>
  <Teleport to="body">
    <div v-if="visible" class="ft-ctx" :style="{ left: x + 'px', top: y + 'px' }">
      <div class="ft-ctx-item" @click="$emit('edit')">编辑信息</div>
      <div class="ft-ctx-item" @click="$emit('manage-relation')">婚姻与关系</div>
      <div
        v-if="canManageChildren"
        class="ft-ctx-item"
        @click="$emit('spouse-member')"
      >子女归属</div>
      <div class="ft-ctx-sep" />
      <div class="ft-ctx-item" @click="$emit('quick-add', 'child')">添加子女</div>
      <div
        v-if="!member?.isSpouseMember"
        class="ft-ctx-item"
        @click="$emit('quick-add', 'parent')"
      >添加父母</div>
      <div
        v-if="!member?.isSpouseMember"
        class="ft-ctx-item"
        @click="$emit('quick-add', 'sibling')"
      >添加兄弟姐妹</div>
      <div class="ft-ctx-item" @click="$emit('quick-add', 'spouse')">
        {{ member?.isSpouseMember ? '编辑配偶' : '添加配偶' }}
      </div>
      <div class="ft-ctx-sep" />
      <div class="ft-ctx-item danger" @click="$emit('delete')">删除成员</div>
    </div>
  </Teleport>
</template>

<script setup>
defineProps({
  visible: { type: Boolean, default: false },
  x: { type: Number, default: 0 },
  y: { type: Number, default: 0 },
  member: { type: Object, default: null },
  canManageChildren: { type: Boolean, default: false },
});
defineEmits(["edit", "manage-relation", "spouse-member", "quick-add", "delete"]);
</script>

<style>
/* ── 右键菜单（全局，不 scoped；Teleport 到 body，脱离父组件 DOM 层级）── */
.ft-ctx {
  position: fixed;
  z-index: 9999;
  background: #fff;
  border: 1px solid rgba(200, 196, 188, 0.6);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
  padding: 4px 0;
  min-width: 140px;
  backdrop-filter: blur(8px);
}
.ft-ctx-item {
  padding: 8px 16px;
  font-size: 13px;
  cursor: pointer;
  color: #333;
  transition: background 0.15s;
}
.ft-ctx-item:hover {
  background: rgba(141, 168, 188, 0.15);
}
.ft-ctx-item.danger {
  color: #ef4444;
}
.ft-ctx-sep {
  height: 1px;
  background: rgba(200, 196, 188, 0.5);
  margin: 3px 0;
}
</style>
