import { MarriageKind, RelationType, UNION_TYPES } from '../config/relationTypes'
import { attrsOf, parentChildOf } from '../domain/unionAttrs'

export const DEFAULT_ADVANCED_SEARCH_CRITERIA = Object.freeze({
  nameKeyword: '',
  nameMode: 'contains',
  logic: 'and',
  generationMin: null,
  generationMax: null,
  birthYearStart: null,
  birthYearEnd: null,
  includeUnknownBirthYear: true,
  relationTypes: [],
  unionKinds: [],
  origins: [],
  sortBy: 'name',
  sortOrder: 'asc',
})

export const RELATION_TYPE_OPTIONS = Object.freeze([
  { value: RelationType.FATHER, label: '父母' },
  { value: RelationType.MOTHER, label: '父母' },
  { value: RelationType.SON, label: '子女' },
  { value: RelationType.DAUGHTER, label: '子女' },
  { value: RelationType.ADOPTED_SON, label: '领养' },
  { value: RelationType.ADOPTED_DAUGHTER, label: '领养' },
  { value: RelationType.SPOUSE, label: '配偶' },
  { value: RelationType.DIVORCED, label: '前配偶' },
  { value: RelationType.PARTNER, label: '伴侣' },
  { value: RelationType.ELDER_BROTHER, label: '旁系同辈' },
  { value: RelationType.YOUNGER_BROTHER, label: '旁系同辈' },
  { value: RelationType.ELDER_SISTER, label: '旁系同辈' },
  { value: RelationType.YOUNGER_SISTER, label: '旁系同辈' },
])

/** 结合名分筛选项：value 为 MarriageKind，伴侣用 'partner' */
export const UNION_KIND_OPTIONS = Object.freeze([
  { value: MarriageKind.PRINCIPAL, label: '正室 / 原配' },
  { value: MarriageKind.SUCCESSOR, label: '继室 / 后夫' },
  { value: MarriageKind.CONCUBINE, label: '侧室' },
  { value: MarriageKind.EQUAL, label: '平妻 / 平夫' },
  { value: MarriageKind.UXORILOCAL, label: '入赘' },
  { value: MarriageKind.COHABIT, label: '事实婚姻' },
  { value: RelationType.PARTNER, label: '非婚伴侣' },
])

/** 出身筛选项 */
export const ORIGIN_OPTIONS = Object.freeze([
  { value: 'concubine', label: '庶出（侧室所生）' },
  { value: 'nonmarital', label: '非婚生（伴侣所生）' },
])

const REVERSE_RELATION_TYPE = Object.freeze({
  [RelationType.FATHER]: RelationType.SON,
  [RelationType.MOTHER]: RelationType.DAUGHTER,
  [RelationType.SON]: RelationType.FATHER,
  [RelationType.DAUGHTER]: RelationType.MOTHER,
  [RelationType.ADOPTED_SON]: RelationType.FATHER,
  [RelationType.ADOPTED_DAUGHTER]: RelationType.MOTHER,
  [RelationType.ELDER_BROTHER]: RelationType.YOUNGER_BROTHER,
  [RelationType.YOUNGER_BROTHER]: RelationType.ELDER_BROTHER,
  [RelationType.ELDER_SISTER]: RelationType.YOUNGER_SISTER,
  [RelationType.YOUNGER_SISTER]: RelationType.ELDER_SISTER,
  [RelationType.SPOUSE]: RelationType.SPOUSE,
  [RelationType.DIVORCED]: RelationType.DIVORCED,
  [RelationType.PARTNER]: RelationType.PARTNER,
})

const GENERATION_EDGE_TYPES = new Set([
  RelationType.FATHER,
  RelationType.MOTHER,
  RelationType.SON,
  RelationType.DAUGHTER,
  RelationType.ADOPTED_SON,
  RelationType.ADOPTED_DAUGHTER,
])

function asNumberOrNull(v) {
  if (v === '' || v == null) return null
  const num = Number(v)
  return Number.isFinite(num) ? num : null
}

function normalizeCriteria(criteria = {}) {
  const merged = { ...DEFAULT_ADVANCED_SEARCH_CRITERIA, ...criteria }
  return {
    ...merged,
    nameKeyword: String(merged.nameKeyword ?? '').trim(),
    nameMode: ['contains', 'prefix', 'exact'].includes(merged.nameMode) ? merged.nameMode : 'contains',
    logic: merged.logic === 'or' ? 'or' : 'and',
    generationMin: asNumberOrNull(merged.generationMin),
    generationMax: asNumberOrNull(merged.generationMax),
    birthYearStart: asNumberOrNull(merged.birthYearStart),
    birthYearEnd: asNumberOrNull(merged.birthYearEnd),
    includeUnknownBirthYear: Boolean(merged.includeUnknownBirthYear),
    relationTypes: Array.isArray(merged.relationTypes) ? [...new Set(merged.relationTypes)] : [],
    unionKinds: Array.isArray(merged.unionKinds) ? [...new Set(merged.unionKinds)] : [],
    origins: Array.isArray(merged.origins) ? [...new Set(merged.origins)] : [],
    sortBy: ['name', 'birthYear', 'distance'].includes(merged.sortBy) ? merged.sortBy : 'name',
    sortOrder: merged.sortOrder === 'desc' ? 'desc' : 'asc',
  }
}

function matchName(name, keyword, mode) {
  if (!keyword) return null
  const normalized = String(name ?? '')
  if (mode === 'exact') return normalized === keyword
  if (mode === 'prefix') return normalized.startsWith(keyword)
  return normalized.includes(keyword)
}

function extractBirthYear(member) {
  const raw = String(member?.birthDate ?? '').trim()
  if (!raw) return null
  const match = raw.match(/^(\d{4})/)
  if (!match) return null
  const year = Number(match[1])
  return Number.isFinite(year) ? year : null
}

function buildDistanceMap(baseMemberId, relationships) {
  if (!baseMemberId) return new Map()
  const graph = new Map()
  for (const rel of relationships) {
    if (!rel?.memberId || !rel?.relatedId) continue
    if (!graph.has(rel.memberId)) graph.set(rel.memberId, [])
    if (!graph.has(rel.relatedId)) graph.set(rel.relatedId, [])
    graph.get(rel.memberId).push(rel.relatedId)
    graph.get(rel.relatedId).push(rel.memberId)
  }

  const distanceMap = new Map()
  const queue = [baseMemberId]
  distanceMap.set(baseMemberId, 0)

  while (queue.length) {
    const current = queue.shift()
    const distance = distanceMap.get(current)
    for (const next of graph.get(current) ?? []) {
      if (distanceMap.has(next)) continue
      distanceMap.set(next, distance + 1)
      queue.push(next)
    }
  }

  return distanceMap
}

function buildGenerationMap(baseMemberId, relationships) {
  if (!baseMemberId) return new Map()
  const graph = new Map()

  function addEdge(from, to, delta) {
    if (!graph.has(from)) graph.set(from, [])
    graph.get(from).push({ to, delta })
  }

  for (const rel of relationships) {
    const type = rel?.relationType
    if (!GENERATION_EDGE_TYPES.has(type)) continue
    if (!rel?.memberId || !rel?.relatedId) continue

    if (type === RelationType.FATHER || type === RelationType.MOTHER) {
      const childId = rel.memberId
      const parentId = rel.relatedId
      addEdge(childId, parentId, 1)
      addEdge(parentId, childId, -1)
      continue
    }

    const parentId = rel.memberId
    const childId = rel.relatedId
    addEdge(parentId, childId, -1)
    addEdge(childId, parentId, 1)
  }

  const levelMap = new Map()
  const queue = [baseMemberId]
  levelMap.set(baseMemberId, 0)

  while (queue.length) {
    const current = queue.shift()
    const currentLevel = levelMap.get(current)
    for (const edge of graph.get(current) ?? []) {
      if (levelMap.has(edge.to)) continue
      levelMap.set(edge.to, currentLevel + edge.delta)
      queue.push(edge.to)
    }
  }

  return levelMap
}

function getMemberRelationTypeSet(memberId, relationships) {
  const set = new Set()
  for (const rel of relationships) {
    if (!rel?.memberId || !rel?.relatedId) continue
    if (rel.memberId === memberId && rel.relationType) {
      set.add(rel.relationType)
    }
    if (rel.relatedId === memberId && rel.relationType) {
      const reverse = REVERSE_RELATION_TYPE[rel.relationType]
      if (reverse) set.add(reverse)
    }
  }
  return set
}

/** Map<memberId, Set<名分>>：成员参与的结合边名分（伴侣记为 'partner'） */
function buildUnionKindMap(relationships) {
  const map = new Map()
  const add = (id, kind) => {
    if (!kind) return
    if (!map.has(id)) map.set(id, new Set())
    map.get(id).add(kind)
  }
  for (const rel of relationships) {
    if (!UNION_TYPES.has(rel.relationType)) continue
    const kind = rel.relationType === RelationType.PARTNER ? RelationType.PARTNER : attrsOf(rel).kind
    add(rel.memberId, kind)
    add(rel.relatedId, kind)
  }
  return map
}

/** Map<childId, Set<'concubine'|'nonmarital'>>：由生父母之间的结合名分推出的出身 */
function buildOriginMap(relationships) {
  const unionByPair = new Map()
  for (const rel of relationships) {
    if (!UNION_TYPES.has(rel.relationType)) continue
    unionByPair.set(`${rel.memberId}|${rel.relatedId}`, rel)
    unionByPair.set(`${rel.relatedId}|${rel.memberId}`, rel)
  }
  const map = new Map()
  for (const rel of relationships) {
    const pc = parentChildOf(rel)
    if (!pc) continue
    const other = attrsOf(rel).otherParentId
    if (other == null) continue
    if ([RelationType.ADOPTED_SON, RelationType.ADOPTED_DAUGHTER].includes(rel.relationType)) continue
    const union = unionByPair.get(`${pc.parentId}|${other}`)
    if (!union) continue
    const origin = union.relationType === RelationType.PARTNER
      ? 'nonmarital'
      : (attrsOf(union).kind === MarriageKind.CONCUBINE ? 'concubine' : null)
    if (!origin) continue
    if (!map.has(pc.childId)) map.set(pc.childId, new Set())
    map.get(pc.childId).add(origin)
  }
  return map
}

function hasAny(set, values) {
  return values.some(v => set.has(v))
}

function compareNullableNumber(a, b) {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  return a - b
}

export function summarizeCriteria(criteria = {}) {
  const c = normalizeCriteria(criteria)
  return JSON.stringify(c)
}

export function runAdvancedMemberSearch({
  members = [],
  relationships = [],
  baseMemberId = null,
  criteria = {},
}) {
  const startAt = Date.now()
  const c = normalizeCriteria(criteria)
  const generationMap = buildGenerationMap(baseMemberId, relationships)
  const distanceMap = buildDistanceMap(baseMemberId, relationships)

  const warnings = []
  const needGeneration = c.generationMin != null || c.generationMax != null
  const needDistanceSort = c.sortBy === 'distance'
  if (!baseMemberId && (needGeneration || needDistanceSort)) {
    warnings.push('未选择基准人：辈分筛选和关系远近排序已降级处理。')
  }

  const relationFilterEnabled = c.relationTypes.length > 0
  const unionKindFilterEnabled = c.unionKinds.length > 0
  const originFilterEnabled = c.origins.length > 0
  const unionKindMap = unionKindFilterEnabled ? buildUnionKindMap(relationships) : null
  const originMap = originFilterEnabled ? buildOriginMap(relationships) : null
  const yearFilterEnabled = c.birthYearStart != null || c.birthYearEnd != null

  const rows = members.map((member) => {
    const birthYear = extractBirthYear(member)
    const generation = generationMap.has(member.id) ? generationMap.get(member.id) : null
    const distance = distanceMap.has(member.id) ? distanceMap.get(member.id) : null
    const relationTypeSet = getMemberRelationTypeSet(member.id, relationships)

    const checks = []
    const reasons = []

    const nameMatched = matchName(member.name, c.nameKeyword, c.nameMode)
    if (nameMatched != null) {
      checks.push(nameMatched)
      if (nameMatched) reasons.push(`姓名命中(${c.nameMode})`)
    }

    if (yearFilterEnabled) {
      let yearMatched = true
      if (birthYear == null) {
        yearMatched = c.includeUnknownBirthYear
      } else {
        if (c.birthYearStart != null && birthYear < c.birthYearStart) yearMatched = false
        if (c.birthYearEnd != null && birthYear > c.birthYearEnd) yearMatched = false
      }
      checks.push(yearMatched)
      if (yearMatched) reasons.push('出生年份命中')
    }

    if (relationFilterEnabled) {
      const relationMatched = hasAny(relationTypeSet, c.relationTypes)
      checks.push(relationMatched)
      if (relationMatched) reasons.push('关系类型命中')
    }

    if (unionKindFilterEnabled) {
      const matchedKind = hasAny(unionKindMap.get(member.id) ?? new Set(), c.unionKinds)
      checks.push(matchedKind)
      if (matchedKind) reasons.push('婚姻名分命中')
    }

    if (originFilterEnabled) {
      const matchedOrigin = hasAny(originMap.get(member.id) ?? new Set(), c.origins)
      checks.push(matchedOrigin)
      if (matchedOrigin) reasons.push('出身命中')
    }

    if (needGeneration && baseMemberId) {
      let generationMatched = generation != null
      if (generationMatched && c.generationMin != null && generation < c.generationMin) generationMatched = false
      if (generationMatched && c.generationMax != null && generation > c.generationMax) generationMatched = false
      checks.push(generationMatched)
      if (generationMatched) reasons.push('辈分范围命中')
    }

    const matched = checks.length === 0
      ? true
      : (c.logic === 'and' ? checks.every(Boolean) : checks.some(Boolean))

    return {
      ...member,
      birthYear,
      generation,
      distance,
      relationTypes: [...relationTypeSet],
      matchedReasons: reasons,
      matched,
    }
  })

  const results = rows.filter(r => r.matched)

  results.sort((a, b) => {
    let value = 0
    if (c.sortBy === 'birthYear') {
      value = compareNullableNumber(a.birthYear, b.birthYear)
    } else if (c.sortBy === 'distance' && baseMemberId) {
      value = compareNullableNumber(a.distance, b.distance)
      if (value === 0) value = String(a.name ?? '').localeCompare(String(b.name ?? ''), 'zh-Hans-CN')
    } else {
      value = String(a.name ?? '').localeCompare(String(b.name ?? ''), 'zh-Hans-CN')
    }
    return c.sortOrder === 'desc' ? -value : value
  })

  return {
    criteria: c,
    results,
    total: results.length,
    warnings,
    durationMs: Date.now() - startAt,
  }
}
