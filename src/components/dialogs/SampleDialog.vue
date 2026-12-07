<template>
  <el-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)"
    title="生成示例族谱" width="420px" :close-on-click-modal="false">
    <div class="sample-dialog-body">
      <div class="sample-desc">将随机生成一棵完整的家族树，包含成员信息与亲属关系。</div>
      <el-form label-width="90px" class="sample-form">
        <el-form-item label="代数">
          <div class="slider-row">
            <el-slider v-model="form.generations" :min="2" :max="6" :step="1" style="flex:1" />
            <span class="slider-val">{{ form.generations }} 代</span>
          </div>
          <div class="form-hint">从始祖算起，共几代人</div>
        </el-form-item>
        <el-form-item label="人口数量">
          <div class="slider-row">
            <el-input-number
              v-model="form.targetCount"
              :min="MIN_TARGET_COUNT"
              :max="MAX_TARGET_COUNT"
              :step="2"
              controls-position="right"
              style="width: 140px"
            />
            <span class="slider-val">人</span>
          </div>
          <div class="form-hint" :class="{ 'form-hint--warn': isOutOfFeasibleRange }">
            该代数下建议 {{ feasibleRange.min }}～{{ feasibleRange.max }} 人{{ isOutOfFeasibleRange ? '，将尽量接近上限/下限生成' : '' }}
          </div>
        </el-form-item>
        <el-form-item label="民间情形">
          <el-checkbox v-model="form.includeFolk" :disabled="!folkAllowed">
            含多段存续婚姻 / 非婚伴侣及其子女
          </el-checkbox>
          <div class="form-hint">
            {{ folkAllowed ? '用于演示继亲、同父异母、非婚生等称谓与标签' : '当前族谱为严格一夫一妻制，不可用' }}
          </div>
        </el-form-item>
      </el-form>
    </div>
    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="loading" @click="handleGenerate">生成</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { MarriagePolicy } from '../../config/relationTypes'
import {
  AVG_CHILDREN_MAX,
  AVG_CHILDREN_MIN,
  buildSampleData,
  estimateFinalTotal,
} from '../../domain/sampleTree'
import { useTreeListStore } from '../../stores/treeListStore'

const emit = defineEmits(['update:modelValue', 'generated'])
defineProps({ modelValue: { type: Boolean, default: false } })

const loading = ref(false)
const MIN_TARGET_COUNT = 6
const MAX_TARGET_COUNT = 300
const form = reactive({ generations: 3, targetCount: 12, includeFolk: false })

// 民间情形（多段存续婚姻、非婚伴侣）与严格一夫一妻制冲突，仅在允许多段婚姻的族谱里可选
const treeListStore = useTreeListStore()
const folkAllowed = computed(() => treeListStore.activeMarriagePolicy !== MarriagePolicy.MONOGAMY)

// 当前代数下，大致能生成的人数区间，用于表单提示
const feasibleRange = computed(() => ({
  min: Math.round(estimateFinalTotal(1, 2, form.generations - 1, AVG_CHILDREN_MIN)),
  max: Math.round(estimateFinalTotal(1, 2, form.generations - 1, AVG_CHILDREN_MAX)),
}))
const isOutOfFeasibleRange = computed(() =>
  form.targetCount < feasibleRange.value.min || form.targetCount > feasibleRange.value.max
)

async function handleGenerate() {
  loading.value = true
  try {
    const { members, rels } = buildSampleData(form.generations, form.targetCount, {
      includeFolk: folkAllowed.value && form.includeFolk,
    })
    emit('generated', { members, rels })
    emit('update:modelValue', false)
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.sample-dialog-body { padding: 4px 0 8px; }

.sample-desc {
  font-size: 13px;
  color: var(--gm-text-muted);
  margin-bottom: 20px;
  line-height: 1.6;
}

.sample-form .slider-row {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
}

.sample-form .slider-val {
  font-size: 13px;
  color: var(--gm-text-primary);
  white-space: nowrap;
  min-width: 52px;
  text-align: right;
}

.form-hint {
  font-size: 12px;
  color: var(--gm-text-muted);
  margin-top: 4px;
  line-height: 1.5;
}

.form-hint--warn {
  color: var(--el-color-warning);
}
</style>