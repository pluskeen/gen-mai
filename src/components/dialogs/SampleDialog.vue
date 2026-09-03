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
import { Gender, PARENT_FIRST_TYPES, RelationType } from '../../config/relationTypes'
import {
  ANCESTOR_BIRTH,
  ANCESTOR_BIRTH_DEFAULT,
  FEMALE_CHARS,
  FEMALE_SURNAMES,
  GEN_CHARS,
  MALE_CHARS,
  SURNAMES,
} from '../../config/sampleData'

const emit = defineEmits(['update:modelValue', 'generated'])
defineProps({ modelValue: { type: Boolean, default: false } })

const loading = ref(false)
const MIN_TARGET_COUNT = 6
const MAX_TARGET_COUNT = 300
const form = reactive({ generations: 3, targetCount: 12 })

// -- 目标人数收敛：每对夫妻子女数期望值的取值范围与相关期望系数 --
// 系数均对应生成逻辑（下方 generate() 内）中使用的同一批概率，保持两处口径一致
const AVG_CHILDREN_MIN = 0.3
const AVG_CHILDREN_MAX = 6
const MARRY_RATE = 0.92                          // 对应 8% 未婚分支
const REMARRY_EXTRA_RATE = 0.1 * 0.7             // 离婚后再婚，多出一位配偶成员
const DAUGHTER_GRANDKID_BONUS = 0.5 * 0.28 * 1.5 // 女儿产生"展示孙辈"的期望人数（仅非末代）
const ADOPT_BONUS = 0.08                         // 每对夫妻额外领养一人的概率
const NEXT_COUPLE_RATE = 0.5 * MARRY_RATE        // 儿子成婚后成为下一代夫妇的期望概率
const NON_LAST_CHILD_WEIGHT = 1 + MARRY_RATE * (1 + REMARRY_EXTRA_RATE) + DAUGHTER_GRANDKID_BONUS
const LAST_CHILD_WEIGHT = 1

// 给定起始夫妇数/起始人数/剩余代数/每对夫妻子女数期望值，估算最终总人数
function estimateFinalTotal(startCouples, startMembers, remainingLevels, avgChildren) {
  let members = startMembers
  let couples = startCouples
  for (let i = 0; i < remainingLevels; i++) {
    const isLast = i === remainingLevels - 1
    // 非末代在生成逻辑中强制每对夫妻至少 1 个子女（randInt(1, maxKids)），此处保持口径一致
    const effectiveAvg = isLast ? avgChildren : Math.max(avgChildren, 1)
    const children = couples * effectiveAvg
    const weight = isLast ? LAST_CHILD_WEIGHT : NON_LAST_CHILD_WEIGHT
    members += children * weight + couples * ADOPT_BONUS
    couples = isLast ? 0 : children * NEXT_COUPLE_RATE
  }
  return members
}

// 二分查找使 estimateFinalTotal 逼近 target 的每对夫妻子女数期望值
function solveAvgChildren(startCouples, startMembers, remainingLevels, target) {
  if (remainingLevels <= 0) return AVG_CHILDREN_MIN
  let lo = AVG_CHILDREN_MIN
  let hi = AVG_CHILDREN_MAX
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2
    const total = estimateFinalTotal(startCouples, startMembers, remainingLevels, mid)
    if (total < target) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

// 当前代数下，大致能生成的人数区间，用于表单提示
const feasibleRange = computed(() => ({
  min: Math.round(estimateFinalTotal(1, 2, form.generations - 1, AVG_CHILDREN_MIN)),
  max: Math.round(estimateFinalTotal(1, 2, form.generations - 1, AVG_CHILDREN_MAX)),
}))
const isOutOfFeasibleRange = computed(() =>
  form.targetCount < feasibleRange.value.min || form.targetCount > feasibleRange.value.max
)

const rand = arr => arr[Math.floor(Math.random() * arr.length)]
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1))
const clamp = (v, min, max) => Math.min(Math.max(v, min), max)

function buildSampleData(generations, targetCount) {
  const members = []
  const rels = []
  let seq = Date.now()
  const nextId = () => seq++
  const NOW = new Date().getFullYear()

  const surname = rand(SURNAMES)
  const genChars = [...GEN_CHARS].sort(() => Math.random() - 0.5).slice(0, generations + 2)

  // -- 始祖出生年：代数越多越早 --
  const [birthMin, birthMax] = ANCESTOR_BIRTH[generations] ?? ANCESTOR_BIRTH_DEFAULT
  const ancestorBirth = randInt(birthMin, birthMax)

  // -- 命名（带重名校验，同一次生成内不重复姓名） --
  const usedNames = new Set()
  function pickUniqueName(candidateFn, maxAttempts = 50) {
    let name = candidateFn()
    for (let i = 1; i < maxAttempts && usedNames.has(name); i++) {
      name = candidateFn()
    }
    usedNames.add(name)
    return name
  }

  // 子女随父姓；只有"嫁入/娶入"的外来配偶才用 makeSpouseName 另起异姓
  function makeName(gender, gen, customSurname = null) {
    const sn = customSurname ?? surname
    return pickUniqueName(() => {
      if (gender === Gender.MALE) return sn + (genChars[gen] ?? genChars[0]) + rand(MALE_CHARS)
      return sn + rand(FEMALE_CHARS) + rand(FEMALE_CHARS)
    })
  }

  // 生成外来配偶（异姓）名
  function makeSpouseName(gender, gen, excludeSurname) {
    const pool = [...SURNAMES, ...FEMALE_SURNAMES].filter(s => s !== excludeSurname)
    return pickUniqueName(() => {
      const sn = rand(pool)
      if (gender === Gender.MALE) return sn + (genChars[gen] ?? genChars[0]) + rand(MALE_CHARS)
      return sn + rand(FEMALE_CHARS) + rand(FEMALE_CHARS)
    })
  }

  // -- 年龄 -> 已故概率 --
  function calcDeceased(birthYear) {
    const age = NOW - birthYear
    if (age > 90) return Math.random() < 0.97
    if (age > 80) return Math.random() < 0.75
    if (age > 70) return Math.random() < 0.35
    if (age > 60) return Math.random() < 0.12
    if (age > 50) return Math.random() < 0.04
    return false
  }

  function randDate(year) {
    const month = randInt(1, 12)
    const day = randInt(1, new Date(year, month, 0).getDate())
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }

  function calcDeathYear(birthYear) {
    const age = NOW - birthYear
    let deathYear
    if (age > 90) deathYear = randInt(birthYear + 75, NOW - 1)
    else if (age > 80) deathYear = randInt(birthYear + 70, NOW - 1)
    else if (age > 70) deathYear = randInt(birthYear + 65, NOW - 1)
    else deathYear = randInt(birthYear + 55, NOW - 1)
    return randDate(deathYear)
  }

  // -- 成员工厂 --
  function makeMember(gender, gen, birthYear, extra = {}) {
    const { customSurname, customName, ...restExtra } = extra
    const id = nextId()
    const deceased = calcDeceased(birthYear)
    members.push({
      id,
      name: customName ?? makeName(gender, gen, customSurname ?? null),
      gender,
      isDeceased: deceased,
      avatar: '',
      birthDate: randDate(birthYear),
      deathDate: deceased ? calcDeathYear(birthYear) : '',
      phones: [],
      notes: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...restExtra,
    })
    return id
  }

  function addRel(memberId, relatedId, relationType) {
    rels.push({ id: nextId(), memberId, relatedId, relationType, createdAt: new Date().toISOString() })
  }

  // -- 核心递归 --
  // parentPairs: [{ fatherId, motherId, fatherBirth, fatherSurname }]
  function generate(parentPairs, gen) {
    if (gen >= generations) return
    const isLast = gen === generations - 1
    const nextPairs = []

    // 每次进入新一代都基于真实已生成人数与真实夫妇数重新收敛，逼近目标人数
    const remainingLevels = generations - gen
    const avgChildren = solveAvgChildren(parentPairs.length, members.length, remainingLevels, targetCount)
    const baseMaxKids = isLast
      ? clamp(Math.round(avgChildren * 2), 0, 12)
      : clamp(Math.round(avgChildren * 2 - 1), 1, 12)

    for (const { fatherId, motherId, fatherBirth, fatherSurname } of parentPairs) {
      // 婚育年龄 23-30，子女间隔 2-4 年
      const firstBirth = fatherBirth + randInt(23, 30)

      // 年代修正：1970 前多孩，1985 后独生子女政策
      let maxKids = baseMaxKids
      if (firstBirth < 1970) maxKids = Math.min(baseMaxKids + 1, 12)
      else if (firstBirth > 1985) maxKids = Math.min(baseMaxKids, 2)
      maxKids = Math.max(maxKids, isLast ? 0 : 1)

      const count = isLast ? randInt(0, maxKids) : randInt(1, maxKids)

      // -- 本婚子女（随父姓） --
      for (let i = 0; i < count; i++) {
        const gender = Math.random() < 0.5 ? Gender.MALE : Gender.FEMALE
        const childBirth = firstBirth + i * randInt(2, 4)
        const childId = makeMember(gender, gen, childBirth, { customSurname: fatherSurname })
        const childRel = gender === Gender.MALE ? RelationType.SON : RelationType.DAUGHTER
        addRel(fatherId, childId, childRel)
        if (motherId) addRel(motherId, childId, childRel)

        if (isLast) continue

        // 未婚（8%）
        if (Math.random() < 0.08) continue

        const spBirth = childBirth + randInt(-3, 3)

        if (gender === Gender.MALE) {
          // 儿媳妇用异姓
          const wifeId = makeMember(Gender.FEMALE, gen, spBirth, {
            customName: makeSpouseName(Gender.FEMALE, gen, fatherSurname),
            isSpouseMember: true,
          })
          addRel(childId, wifeId, RelationType.SPOUSE)

          // 离婚（10%）-> 正婚改为 divorced -> 70% 概率再婚
          if (Math.random() < 0.1) {
            rels[rels.length - 1].relationType = RelationType.DIVORCED
            if (Math.random() < 0.7) {
              const rmBirth = childBirth + randInt(-3, 5)
              const rmWifeId = makeMember(Gender.FEMALE, gen, rmBirth, {
                customName: makeSpouseName(Gender.FEMALE, gen, fatherSurname),
                isSpouseMember: true,
              })
              addRel(childId, rmWifeId, RelationType.REMARRIED)
              nextPairs.push({ fatherId: childId, motherId: rmWifeId, fatherBirth: childBirth, fatherSurname })
            } else {
              nextPairs.push({ fatherId: childId, motherId: null, fatherBirth: childBirth, fatherSurname })
            }
          } else {
            nextPairs.push({ fatherId: childId, motherId: wifeId, fatherBirth: childBirth, fatherSurname })
          }
        }

        if (gender === Gender.FEMALE) {
          const husbBirth = childBirth + randInt(-3, 3)
          const husbSurname = rand([...SURNAMES, ...FEMALE_SURNAMES].filter(s => s !== fatherSurname))
          const husbId = makeMember(Gender.MALE, gen, husbBirth, { customSurname: husbSurname, isSpouseMember: true })
          addRel(childId, husbId, RelationType.SPOUSE)

          // 离婚（10%）
          let activeHusbId = husbId
          let activeHusbSurname = husbSurname
          if (Math.random() < 0.1) {
            rels[rels.length - 1].relationType = RelationType.DIVORCED
            activeHusbId = null
            if (Math.random() < 0.7) {
              // 再婚
              const rmHusbBirth = childBirth + randInt(-3, 5)
              const rmHusbSurname = rand([...SURNAMES, ...FEMALE_SURNAMES].filter(s => s !== fatherSurname))
              const rmHusbId = makeMember(Gender.MALE, gen, rmHusbBirth, { customSurname: rmHusbSurname, isSpouseMember: true })
              addRel(childId, rmHusbId, RelationType.REMARRIED)
              activeHusbId = rmHusbId
              activeHusbSurname = rmHusbSurname
            }
          }

          // 28% 展示孙辈（需有现任配偶）
          if (activeHusbId && Math.random() < 0.28) {
            const femCount = randInt(1, Math.min(maxKids, 2))
            for (let j = 0; j < femCount; j++) {
              const gcBirth = childBirth + randInt(24, 30) + j * randInt(2, 3)
              const gcGender = Math.random() < 0.5 ? Gender.MALE : Gender.FEMALE
              const gcId = makeMember(gcGender, gen + 1, gcBirth, { customSurname: activeHusbSurname })
              const gcRel = gcGender === Gender.MALE ? RelationType.SON : RelationType.DAUGHTER
              addRel(childId, gcId, gcRel)
              addRel(activeHusbId, gcId, gcRel)
            }
          }
        }
      }

      // -- 领养（8%）--
      if (Math.random() < 0.08) {
        const adoptBirth = fatherBirth + randInt(24, 32)
        const adoptGender = Math.random() < 0.5 ? Gender.MALE : Gender.FEMALE
        const adoptId = makeMember(adoptGender, gen, adoptBirth, {
          customSurname: fatherSurname,
        })
        const adoptRel = adoptGender === Gender.MALE ? RelationType.ADOPTED_SON : RelationType.ADOPTED_DAUGHTER
        addRel(fatherId, adoptId, adoptRel)
        if (motherId) addRel(motherId, adoptId, adoptRel)
      }
    }

    generate(nextPairs, gen + 1)
  }

  // -- 始祖夫妇 --
  const ancestorId = makeMember(Gender.MALE, 0, ancestorBirth, { customSurname: surname })
  const wifeBirth = ancestorBirth + randInt(-3, 3)
  const ancestorWifeId = makeMember(Gender.FEMALE, 0, wifeBirth, {
    customName: makeSpouseName(Gender.FEMALE, 0, surname),
    isSpouseMember: true,
  })
  addRel(ancestorId, ancestorWifeId, RelationType.SPOUSE)

  generate([{ fatherId: ancestorId, motherId: ancestorWifeId, fatherBirth: ancestorBirth, fatherSurname: surname }], 1)

  // 后处理：为外来配偶写入 biologicalChildIds，并移除其子女关系记录
  const smIds = new Set(members.filter(m => m.isSpouseMember).map(m => m.id))
  for (const m of members) {
    if (m.isSpouseMember) {
      m.biologicalChildIds = rels
        .filter(r => PARENT_FIRST_TYPES.has(r.relationType) && r.memberId === m.id)
        .map(r => r.relatedId)
    }
  }
  // 移除外来配偶 -> 子女的关系记录
  const cleanedRels = rels.filter(r =>
    !(PARENT_FIRST_TYPES.has(r.relationType) && smIds.has(r.memberId))
  )

  return { members, rels: cleanedRels }
}

async function handleGenerate() {
  loading.value = true
  try {
    const { members, rels } = buildSampleData(form.generations, form.targetCount)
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