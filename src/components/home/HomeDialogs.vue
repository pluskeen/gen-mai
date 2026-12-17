<template>
  <HistoryPanel
    :model-value="showHistory"
    :readonly="readonly"
    @update:model-value="emit('update:showHistory', $event)"
    @restored="emit('history-restored')"
  />
  <SampleDialog :model-value="sampleDialogVisible" @update:model-value="emit('update:sampleDialogVisible', $event)" @generated="emit('sample-generated', $event)" />
  <AddMemberDialog :model-value="addMemberDialogVisible" @update:model-value="emit('update:addMemberDialogVisible', $event)" />
  <QuickAddDialog
    :model-value="quickAddDialogVisible"
    :anchor-member="quickAddAnchorMember"
    :initial-mode="quickAddMode"
    @update:model-value="emit('update:quickAddDialogVisible', $event)"
  />
  <AddChildDialog
    :model-value="addChildDialogVisible"
    :anchor-member="addChildAnchorMember"
    :preset-other-parent-id="addChildPresetOtherParent"
    locked-other-parent
    @update:model-value="emit('update:addChildDialogVisible', $event)"
  />
  <MemberEditDialog :model-value="editDialogVisible" :member="editingMember" @update:model-value="emit('update:editDialogVisible', $event)" />
  <SpouseMemberDialog :model-value="spouseMemberDialogVisible" :member="spouseMember" @update:model-value="emit('update:spouseMemberDialogVisible', $event)" />
  <MarriageManagerDialog
    :model-value="marriageManagerVisible"
    :member="marriageMember"
    @update:model-value="emit('update:marriageManagerVisible', $event)"
    @add-child="emit('add-child', $event)"
  />
  <KinshipReview :model-value="showKinshipReview" @update:model-value="emit('update:showKinshipReview', $event)" />
</template>

<script setup>
import AddChildDialog from "../dialogs/AddChildDialog.vue";
import AddMemberDialog from "../dialogs/AddMemberDialog.vue";
import MemberEditDialog from "../dialogs/MemberEditDialog.vue";
import QuickAddDialog from "../dialogs/QuickAddDialog.vue";
import SampleDialog from "../dialogs/SampleDialog.vue";
import SpouseMemberDialog from "../dialogs/SpouseMemberDialog.vue";
import MarriageManagerDialog from "../dialogs/MarriageManagerDialog.vue";
import HistoryPanel from "../panels/HistoryPanel.vue";
import KinshipReview from "../panels/KinshipReview.vue";

defineProps({
  readonly: { type: Boolean, default: false },
  showHistory: { type: Boolean, default: false },
  sampleDialogVisible: { type: Boolean, default: false },
  addMemberDialogVisible: { type: Boolean, default: false },
  quickAddDialogVisible: { type: Boolean, default: false },
  quickAddAnchorMember: { type: Object, default: null },
  quickAddMode: { type: String, default: "child" },
  addChildDialogVisible: { type: Boolean, default: false },
  addChildAnchorMember: { type: Object, default: null },
  addChildPresetOtherParent: { type: [String, Number], default: null },
  editDialogVisible: { type: Boolean, default: false },
  editingMember: { type: Object, default: null },
  spouseMemberDialogVisible: { type: Boolean, default: false },
  spouseMember: { type: Object, default: null },
  marriageManagerVisible: { type: Boolean, default: false },
  marriageMember: { type: Object, default: null },
  showKinshipReview: { type: Boolean, default: false },
});

const emit = defineEmits([
  "update:showHistory",
  "update:sampleDialogVisible",
  "update:addMemberDialogVisible",
  "update:quickAddDialogVisible",
  "update:addChildDialogVisible",
  "update:editDialogVisible",
  "update:spouseMemberDialogVisible",
  "update:marriageManagerVisible",
  "update:showKinshipReview",
  "history-restored",
  "sample-generated",
  "add-child",
]);
</script>
