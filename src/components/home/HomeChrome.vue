<template>
  <!-- 非专注模式下的浮动控件与侧栏 -->
  <!-- 无族谱时这些控件都没有操作对象，全部隐藏，只保留左上角的登录/族谱入口 -->
  <template v-if="hasTree">
    <ZoomControls
      :scale="scale"
      @zoom-in="emit('zoom-in')"
      @zoom-out="emit('zoom-out')"
      @reset-view="emit('reset-view')"
      @fit-view="emit('fit-view')"
    />

    <StatsPanel :members="members" :relationships="relationships" />

    <CornerPanel
      :members="members"
      :relationships="relationships"
      :base-member="baseMember"
      @found="emit('search-found', $event)"
      @clear="emit('search-clear')"
    />

    <ViewSchemeSwitcher />

    <!-- 侧栏编辑入口 -->
    <SideActions
      :is-empty="isEmpty"
      :current-member="baseMember"
      :current-has-children="currentHasChildren"
      :select-mode="selectMode"
      :selected-count="selectedCount"
      :has-member="hasMember"
      :readonly="readonly"
      @add-member="emit('add-member')"
      @add-sample="emit('add-sample')"
      @clear-all="emit('clear-all')"
      @kinship-review="emit('kinship-review')"
      @history="emit('history')"
      @enter-select-mode="emit('enter-select-mode')"
      @exit-select-mode="emit('exit-select-mode')"
      @confirm-delete="emit('confirm-delete')"
      @quick-add="emit('quick-add', $event)"
      @spouse-member-manage="emit('spouse-member-manage')"
    />
  </template>

  <!-- 无族谱时不展示族谱选择器：此时只有空状态引导页有意义，
       留一个「未选择族谱」的下拉既误导又占位 -->
  <div class="top-left-bar">
    <AuthPanel @sync="emit('sync')" />
    <div v-if="hasTree" class="tree-status-row">
      <TreeSwitcher
        @switch="emit('tree-switch', $event)"
        @export-poster="emit('export-poster', $event)"
      />
      <DataValidationBadge
        :errors="errors"
        :warnings="warnings"
        :is-empty="isEmpty"
        @refresh="emit('validation-refresh')"
        @locate-member="emit('locate-member', $event)"
        @edit-member="emit('edit-issue-member', $event)"
      />
      <ChangeStatusBar
        :sync-tree="syncTree"
        @reviewed="emit('reviewed')"
        @previewed="emit('previewed')"
      />
    </div>
  </div>
</template>

<script setup>
import AuthPanel from "../AuthPanel.vue";
import TreeSwitcher from "../controls/TreeSwitcher.vue";
import ViewSchemeSwitcher from "../controls/ViewSchemeSwitcher.vue";
import ZoomControls from "../controls/ZoomControls.vue";
import DataValidationBadge from "../DataValidationBadge.vue";
import ChangeStatusBar from "../panels/ChangeStatusBar.vue";
import CornerPanel from "../panels/CornerPanel.vue";
import SideActions from "../panels/SideActions.vue";
import StatsPanel from "../panels/StatsPanel.vue";

defineProps({
  scale: { type: Number, default: 1 },
  /** 是否有激活族谱；false 时隐藏所有依赖族谱的浮动控件 */
  hasTree: { type: Boolean, default: true },
  members: { type: Array, default: () => [] },
  relationships: { type: Array, default: () => [] },
  baseMember: { type: Object, default: null },
  isEmpty: { type: Boolean, default: true },
  currentHasChildren: { type: Boolean, default: false },
  selectMode: { type: Boolean, default: false },
  selectedCount: { type: Number, default: 0 },
  hasMember: { type: Boolean, default: false },
  errors: { type: Array, default: () => [] },
  warnings: { type: Array, default: () => [] },
  /** 协作者未对齐云端时侧栏编辑入口置灰（§1.1 B） */
  readonly: { type: Boolean, default: false },
  /** 同步本机正式树（由 Home 的 useCloudSync 提供） */
  syncTree: { type: Function, required: true },
});

const emit = defineEmits([
  "zoom-in",
  "zoom-out",
  "reset-view",
  "fit-view",
  "search-found",
  "search-clear",
  "add-member",
  "add-sample",
  "clear-all",
  "kinship-review",
  "history",
  "enter-select-mode",
  "exit-select-mode",
  "confirm-delete",
  "quick-add",
  "spouse-member-manage",
  "validation-refresh",
  "locate-member",
  "edit-issue-member",
  "sync",
  "tree-switch",
  "export-poster",
  "reviewed",
  "previewed",
]);
</script>

<style scoped>
.top-left-bar {
  position: fixed;
  top: 20px;
  left: 20px;
  z-index: 200;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.tree-status-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  max-width: min(920px, calc(100vw - 40px));
}
</style>
