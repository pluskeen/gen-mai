<template>
  <el-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)"
    title="生成示例族谱" width="440px" :close-on-click-modal="false">
    <div class="sample-dialog-body">
      <!-- 预设列表 -->
      <template v-if="mode !== 'custom'">
        <div class="sample-desc">选一套预设，或自定义参数随机生成。</div>

        <div class="sample-list" role="radiogroup" aria-label="示例预设">
          <button
            v-for="p in SAMPLE_PRESETS"
            :key="p.id"
            type="button"
            class="sample-option"
            :class="{
              'sample-option--on': mode === p.id,
              'sample-option--disabled': p.includeFolk && !folkAllowed,
            }"
            :disabled="p.includeFolk && !folkAllowed"
            :aria-checked="mode === p.id"
            role="radio"
            @click="mode = p.id"
          >
            <span class="sample-option-radio" aria-hidden="true" />
            <span class="sample-option-body">
              <span class="sample-option-title">{{ p.label }}</span>
              <span class="sample-option-desc">{{ p.description }}</span>
              <span class="sample-option-meta">
                {{ p.generations }} 代 · {{ p.targetCount }} 人
                <template v-if="p.kind === 'fixed'"> · 含头像</template>
              </span>
              <span v-if="p.includeFolk && !folkAllowed" class="sample-option-warn">
                当前族谱为严格一夫一妻制，不可用
              </span>
            </span>
          </button>

          <button
            type="button"
            class="sample-option"
            role="radio"
            :aria-checked="false"
            @click="mode = 'custom'"
          >
            <span class="sample-option-radio" aria-hidden="true" />
            <span class="sample-option-body">
              <span class="sample-option-title">自定义随机</span>
              <span class="sample-option-desc">自行设定代数、人数，可选复杂婚姻</span>
            </span>
          </button>
        </div>
      </template>

      <!-- 自定义：单独一页，避免列表+表单叠高 -->
      <template v-else>
        <button type="button" class="sample-back" @click="mode = SAMPLE_PRESETS[0]?.id ?? 'tang'">
          ← 返回选预设
        </button>
        <div class="sample-desc">设定代数与人数后生成；每次结果随机。</div>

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
          <el-form-item label="复杂婚姻">
            <el-checkbox v-model="form.includeFolk" :disabled="!folkAllowed">
              含多段存续婚姻 / 非婚伴侣及其子女
            </el-checkbox>
            <div class="form-hint">
              {{ folkAllowed ? '用于演示继亲、同父异母、非婚生等称谓与标签' : '当前族谱为严格一夫一妻制，不可用' }}
            </div>
          </el-form-item>
        </el-form>
      </template>
    </div>
    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="loading" @click="handleGenerate">生成</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { MarriagePolicy } from '../../config/relationTypes'
import { SAMPLE_PRESETS } from '../../config/sampleData'
import {
  AVG_CHILDREN_MAX,
  AVG_CHILDREN_MIN,
  buildSampleData,
  buildSampleFromPreset,
  estimateFinalTotal,
} from '../../domain/sampleTree'
import { useTreeListStore } from '../../stores/treeListStore'

const emit = defineEmits(['update:modelValue', 'generated'])
defineProps({ modelValue: { type: Boolean, default: false } })

const loading = ref(false)
const MIN_TARGET_COUNT = 6
const MAX_TARGET_COUNT = 300
const mode = ref(SAMPLE_PRESETS[0]?.id ?? 'custom')
const form = reactive({ generations: 3, targetCount: 12, includeFolk: false })

const treeListStore = useTreeListStore()
const folkAllowed = computed(() => treeListStore.activeMarriagePolicy !== MarriagePolicy.MONOGAMY)

const activePreset = computed(() =>
  mode.value === 'custom' ? null : SAMPLE_PRESETS.find(p => p.id === mode.value) ?? null
)

watch(folkAllowed, (ok) => {
  if (!ok) {
    form.includeFolk = false
    if (activePreset.value?.includeFolk) mode.value = 'classic'
  }
})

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
    let members
    let rels
    if (mode.value !== 'custom') {
      ;({ members, rels } = buildSampleFromPreset(mode.value, { folkAllowed: folkAllowed.value }))
    } else {
      ;({ members, rels } = buildSampleData(form.generations, form.targetCount, {
        includeFolk: folkAllowed.value && form.includeFolk,
        seed: (Math.random() * 0xffffffff) >>> 0,
      }))
    }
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
  margin-bottom: 14px;
  line-height: 1.6;
}

.sample-back {
  display: inline-flex;
  align-items: center;
  margin: 0 0 10px;
  padding: 0;
  border: none;
  background: none;
  color: #4a7c57;
  font-size: 13px;
  cursor: pointer;
  line-height: 1.4;
}

.sample-back:hover { opacity: 0.85; text-decoration: underline; }

.sample-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sample-option {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  margin: 0;
  padding: 10px 12px;
  text-align: left;
  border: 1px solid rgba(200, 196, 188, 0.7);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.55);
  color: inherit;
  cursor: pointer;
  transition: border-color 0.12s, background 0.12s, box-shadow 0.12s;
}

.sample-option:hover:not(:disabled) {
  border-color: rgba(74, 124, 87, 0.45);
  background: rgba(255, 255, 255, 0.9);
}

.sample-option--on {
  border-color: rgba(74, 124, 87, 0.7);
  background: rgba(74, 124, 87, 0.08);
  box-shadow: inset 0 0 0 1px rgba(74, 124, 87, 0.18);
}

.sample-option--disabled,
.sample-option:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.sample-option-radio {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  margin-top: 2px;
  border: 1.5px solid rgba(120, 116, 108, 0.55);
  border-radius: 50%;
  background: #fff;
  position: relative;
}

.sample-option--on .sample-option-radio {
  border-color: #4a7c57;
}

.sample-option--on .sample-option-radio::after {
  content: '';
  position: absolute;
  inset: 3px;
  border-radius: 50%;
  background: #4a7c57;
}

.sample-option-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.sample-option-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--gm-text-primary);
  line-height: 1.4;
}

.sample-option-desc {
  font-size: 12px;
  color: var(--gm-text-muted);
  line-height: 1.5;
}

.sample-option-meta {
  font-size: 11px;
  color: var(--gm-text-muted);
  opacity: 0.9;
  line-height: 1.4;
}

.sample-option-warn {
  font-size: 12px;
  color: var(--el-color-warning);
  line-height: 1.4;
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
