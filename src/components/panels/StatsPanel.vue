<template>
  <div class="stats-panel" v-if="members.length > 0">
    <div class="stats-row">
      <span class="stats-label">总人数</span>
      <span class="stats-value">{{ stats.total }}</span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">男 / 女</span>
      <span class="stats-value">
        <span class="val-male">{{ stats.male }}</span>
        <span class="val-sep"> / </span>
        <span class="val-female">{{ stats.female }}</span>
      </span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">传承代数</span>
      <span class="stats-value">{{ stats.generations }} 代</span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">婚姻对数</span>
      <span class="stats-value">{{ stats.couples }} 对</span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">平均子女</span>
      <span class="stats-value">{{ stats.avgChildren }} 人</span>
    </div>
    <div class="stats-divider"></div>
    <div class="stats-row">
      <span class="stats-label">涉及姓氏</span>
      <span class="stats-value surnames-val" :title="stats.surnameList">{{ stats.surnames }} 姓</span>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { ACTIVE_SPOUSE_TYPES, CHILD_FIRST_TYPES, Gender, PARENT_FIRST_TYPES } from '../../config/relationTypes'

const props = defineProps({
  members:       { type: Array, default: () => [] },
  relationships: { type: Array, default: () => [] },
})

const stats = computed(() => {
  const { members, relationships: rels } = props
  if (!members.length) return {}

  const total  = members.length
  const male   = members.filter(m => m.gender === Gender.MALE).length
  const female = members.filter(m => m.gender === Gender.FEMALE).length

  // 代数 BFS
  const parentChildMap = new Map()
  const childIds = new Set()
  rels.forEach(r => {
    let pId, cId
    if (PARENT_FIRST_TYPES.has(r.relationType))     { pId = r.memberId; cId = r.relatedId }
    else if (CHILD_FIRST_TYPES.has(r.relationType)) { cId = r.memberId; pId = r.relatedId }
    else return
    if (!parentChildMap.has(pId)) parentChildMap.set(pId, new Set())
    parentChildMap.get(pId).add(cId)
    childIds.add(cId)
  })
  const roots = members.filter(m => !childIds.has(m.id))
  let generations = 0
  if (roots.length) {
    const queue = roots.map(r => ({ id: r.id, depth: 1 }))
    const visited = new Set()
    let maxDepth = 1
    while (queue.length) {
      const { id, depth } = queue.shift()
      if (visited.has(id)) continue
      visited.add(id)
      if (depth > maxDepth) maxDepth = depth
      ;(parentChildMap.get(id) || new Set()).forEach(cid => queue.push({ id: cid, depth: depth + 1 }))
    }
    generations = maxDepth
  }

  // 婚姻对去重
  const coupleSet = new Set()
  rels.forEach(r => {
    if (ACTIVE_SPOUSE_TYPES.has(r.relationType)) {
      coupleSet.add([r.memberId, r.relatedId].sort().join('-'))
    }
  })

  // 平均子女
  const familyChildCount = [...parentChildMap.values()].map(s => s.size).filter(n => n > 0)
  const avgChildren = familyChildCount.length
    ? (familyChildCount.reduce((a, b) => a + b, 0) / familyChildCount.length).toFixed(1)
    : '0'

  // 姓氏
  const surnameSet = new Set(members.map(m => m.name?.charAt(0)).filter(Boolean))

  return {
    total, male, female, generations,
    couples: coupleSet.size, avgChildren,
    surnames: surnameSet.size,
    surnameList: [...surnameSet].join('、'),
  }
})
</script>

<style scoped>
.stats-panel {
  position: fixed;
  bottom: 76px;
  right: 24px;
  z-index: 100;
  background: var(--gm-panel-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border-radius: 10px;
  padding: 12px 16px;
  box-shadow: var(--gm-shadow-sm);
  border: 1px solid rgba(200, 196, 188, 0.6);
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 130px;
}

.stats-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 18px;
}

.stats-label {
  font-size: 12px;
  color: var(--gm-text-muted);
  white-space: nowrap;
}

.stats-value {
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-text-primary);
  font-variant-numeric: tabular-nums;
}

.val-male   { color: var(--gm-male); }
.val-female { color: var(--gm-female); }
.val-sep    { color: var(--gm-text-muted); font-weight: 400; }

.surnames-val {
  cursor: default;
  max-width: 80px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: inline-block;
}

.stats-divider {
  height: 1px;
  background: rgba(200, 196, 188, 0.5);
  margin: 0 -2px;
}
</style>
