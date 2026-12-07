import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { Gender, MarriageKind, PARENT_FIRST_TYPES, SIBLING_TYPES, UNION_TYPES } from '../config/relationTypes'
import { memberName, relationSentence, relationTypeLabel } from '../utils/relationLabels'
import { coerceRelationTypeByGender } from '../utils/relationGenderSync'
import { listParentIds, repairAllSiblingTreeLinks, syncSiblingOntoParents } from '../domain/siblingTreeLink'
import { attrsOf, listUnionRelations, normalizeUnionData, partnerIdOf, withUnionDefaults } from '../domain/unionAttrs'
import { nextId, reserveIds } from '../utils/idGen'

/** 核心族谱数据：成员、关系、回收站，以及围绕它们的增删改与多族谱持久化 */
export const useTreeStore = defineStore('tree', () => {
  const members = ref([])
  const relationships = ref([])
  const recycleBin = ref([])
  const currentMember = ref(null)
  const kinshipMode   = ref('default')
  // 最近一次操作的中文描述，供 HistoryPanel 等 UI 展示后即被消费清空
  const lastActionDesc = ref('')

  /** 取出并清空最近一次操作描述（一次性消费，避免重复展示） */
  function consumeActionDesc() {
    const d = lastActionDesc.value
    lastActionDesc.value = ''
    return d
  }

  /** 切换称呼计算模式（默认/北方/粤语） */
  function setKinshipMode(mode) {
    const modeLabel = mode === 'guangdong' ? '粤语' : mode === 'north' ? '北方' : '默认'
    if (kinshipMode.value !== mode) {
      lastActionDesc.value = `切换称呼模式为【${modeLabel}】`
    }
    kinshipMode.value = mode
  }

  /** id -> 成员对象的查找表，避免各处重复线性查找 members 数组 */
  const memberMap = computed(() => {
    const map = new Map()
    members.value.forEach(m => map.set(m.id, m))
    return map
  })

  /** 新增成员，自动补全默认字段与时间戳 */
  function addMember(memberData) {
    const genderText = memberData.gender === Gender.FEMALE ? '女' : '男'
    lastActionDesc.value = `添加成员【${memberData.name || '未命名'}】（${genderText}）`
    const newMember = {
      id:                 nextId(),
      birthDate:          '',
      deathDate:          '',
      birthDateLunar:     '',
      deathDateLunar:     '',
      isDeceased:         false,
      avatar:             '',
      phones:             [],
      notes:              '',
      isSpouseMember:     false,
      attrs:              {},
      ...memberData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    members.value.push(newMember)
    return newMember
  }

  /** 成员性别变更后，修正所有指向该成员的关系类型（如 father<->mother），返回被修正的条数 */
  function syncGenderedRelationTypes(memberId, gender) {
    let changedCount = 0

    // relationType describes the related side in this app's data model.
    relationships.value = relationships.value.map(r => {
      if (r.relatedId !== memberId) return r
      const nextType = coerceRelationTypeByGender(r.relationType, gender)
      if (nextType === r.relationType) return r
      changedCount++
      return { ...r, relationType: nextType }
    })

    return changedCount
  }

  /** 更新成员字段（memberData.attrs 与原 attrs 浅合并）；性别变化时联动修正相关关系类型，并同步刷新 currentMember 引用 */
  function updateMember(id, memberData) {
    const index = members.value.findIndex(m => m.id === id)
    if (index !== -1) {
      const prevMember = members.value[index]
      const nextMember = { ...prevMember, ...memberData, updatedAt: new Date().toISOString() }
      if (memberData.attrs) nextMember.attrs = { ...(prevMember.attrs ?? {}), ...memberData.attrs }
      members.value[index] = nextMember

      const changedFields = []
      const fields = ['name', 'gender', 'birthDate', 'deathDate', 'birthDateLunar', 'deathDateLunar', 'isDeceased', 'avatar', 'phones', 'notes', 'attrs']
      for (const key of fields) {
        const prev = JSON.stringify(prevMember[key] ?? null)
        const next = JSON.stringify(members.value[index][key] ?? null)
        if (prev !== next) changedFields.push(key)
      }
      const changedText = changedFields.length ? `：${changedFields.join('、')}` : ''
      lastActionDesc.value = `修改成员【${members.value[index]?.name || ''}】${changedText}`

      if (prevMember.gender !== members.value[index].gender) {
        const changed = syncGenderedRelationTypes(id, members.value[index].gender)
        if (changed > 0) {
          lastActionDesc.value += `（同步修正${changed}条关系）`
        }
      }

      // 若修改的是当前选中成员，同步更新 currentMember 引用
      if (currentMember.value?.id === id) {
        currentMember.value = members.value[index]
      }
    }
  }

  /** 删除成员：本体与相关关系移入回收站快照后再从当前数据中移除 */
  function deleteMember(id) {
    const target = members.value.find(m => m.id === id)
    const name = target?.name || ''
    const relatedRels = relationships.value.filter(r => r.memberId === id || r.relatedId === id)
    const relCount = relatedRels.length
    if (target) {
      recycleBin.value.unshift({
        recycleId: `${id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        deletedAt: new Date().toISOString(),
        member: JSON.parse(JSON.stringify(target)),
        relationships: JSON.parse(JSON.stringify(relatedRels)),
      })
    }
    lastActionDesc.value = `删除成员【${name}】（已移入回收站，同时删除${relCount}条关系）`
    members.value = members.value.filter(m => m.id !== id)
    relationships.value = relationships.value.filter(r => r.memberId !== id && r.relatedId !== id)
    if (currentMember.value?.id === id) currentMember.value = null
  }

  /** 从回收站恢复成员，仅恢复两端仍存在且尚未存在的关系；成员已存在或不存在快照时返回 false */
  function restoreFromRecycle(recycleId) {
    const idx = recycleBin.value.findIndex(i => i.recycleId === recycleId)
    if (idx === -1) return false

    const item = recycleBin.value[idx]
    const member = item.member
    if (!member || members.value.some(m => m.id === member.id)) return false

    members.value.push(JSON.parse(JSON.stringify(member)))

    // 仅恢复仍然引用有效成员的关系
    const memberIdSet = new Set(members.value.map(m => m.id))
    const existingRelIdSet = new Set(relationships.value.map(r => r.id))
    const relsToRestore = (item.relationships ?? []).filter(r => {
      const validEnds = memberIdSet.has(r.memberId) && memberIdSet.has(r.relatedId)
      const idUnused = !existingRelIdSet.has(r.id)
      return validEnds && idUnused
    })

    relationships.value.push(...JSON.parse(JSON.stringify(relsToRestore)))
    recycleBin.value.splice(idx, 1)
    lastActionDesc.value = `恢复成员【${member.name || member.id}】（恢复${relsToRestore.length}条关系）`
    return true
  }

  /** 彻底删除回收站中的一项快照（不可再恢复） */
  function purgeFromRecycle(recycleId) {
    const idx = recycleBin.value.findIndex(i => i.recycleId === recycleId)
    if (idx === -1) return false
    const item = recycleBin.value[idx]
    recycleBin.value.splice(idx, 1)
    lastActionDesc.value = `彻底删除回收站成员【${item?.member?.name || item?.member?.id || ''}】`
    return true
  }

  /** 清空回收站 */
  function clearRecycleBin() {
    const count = recycleBin.value.length
    recycleBin.value = []
    lastActionDesc.value = `清空回收站（${count}项）`
  }

  /** 静默写入亲子边（供同辈挂树复用，避免递归触发 sibling 同步） */
  function pushParentChildLink(parentId, childId, relationType, attrs = {}) {
    relationships.value.push({
      id: nextId(),
      memberId: parentId,
      relatedId: childId,
      relationType,
      attrs: { ...attrs },
      createdAt: new Date().toISOString(),
    })
  }

  /** 新增一条成员间关系；直接同辈边会自动挂到已有父母下，保证进入族谱树 */
  function addRelationship(relationData) {
    const next = withUnionDefaults({
      id: nextId(),
      ...relationData,
      createdAt: new Date().toISOString()
    }, relationships.value, memberMap.value)
    relationships.value.push(next)
    lastActionDesc.value = `新增关系：${relationSentence(memberMap.value, next)}`

    if (SIBLING_TYPES.has(next.relationType)) {
      syncSiblingOntoParents(next.memberId, next.relatedId, {
        relationships: relationships.value,
        memberMap: memberMap.value,
        addParentChild: pushParentChildLink,
      })
    }
  }

  /** 修复已有同辈边未挂父母的历史数据 */
  function repairSiblingTreeLinks() {
    return repairAllSiblingTreeLinks(
      relationships.value,
      memberMap.value,
      pushParentChildLink,
    )
  }

  /** 删除一条关系 */
  function deleteRelationship(id) {
    const rel = relationships.value.find(r => r.id === id)
    lastActionDesc.value = rel ? `删除关系：${relationSentence(memberMap.value, rel)}` : '删除关系'
    relationships.value = relationships.value.filter(r => r.id !== id)
  }

  /** 更新一条关系的字段（如关系类型）；data.attrs 与原 attrs 浅合并 */
  function updateRelationship(id, data) {
    const idx = relationships.value.findIndex(r => r.id === id)
    if (idx !== -1) {
      const prev = relationships.value[idx]
      const next = { ...prev, ...data }
      if (data.attrs) next.attrs = { ...attrsOf(prev), ...data.attrs }
      relationships.value[idx] = next
      if (prev.relationType !== next.relationType) {
        lastActionDesc.value = `修改关系：${relationSentence(memberMap.value, prev)} -> 【${relationTypeLabel(next.relationType)}】`
      } else {
        lastActionDesc.value = `修改关系：${relationSentence(memberMap.value, next)}`
      }
    }
  }

  /** 调整某成员视角的婚序（写入 attrs.orderBy，并按新顺序重排为 1..n） */
  function moveSpouseRelationship(memberId, relId, direction) {
    const ordered = listUnionRelations(memberId, relationships.value, UNION_TYPES)
    const pos = ordered.findIndex(r => r.id === relId)
    if (pos === -1) return
    const targetPos = direction === 'up' ? pos - 1 : pos + 1
    if (targetPos < 0 || targetPos >= ordered.length) return
    const a = ordered[pos]
    const b = ordered[targetPos]
    // 正室 / 继室是由先后推出的默认名分：互换位置时名分跟着换，避免「先娶的反成继室」
    const kindA = attrsOf(a).kind
    const kindB = attrsOf(b).kind
    const swapKinds =
      (kindA === MarriageKind.PRINCIPAL && kindB === MarriageKind.SUCCESSOR) ||
      (kindA === MarriageKind.SUCCESSOR && kindB === MarriageKind.PRINCIPAL)
    ;[ordered[pos], ordered[targetPos]] = [b, a]

    const key = String(memberId)
    const orderById = new Map(ordered.map((r, i) => [r.id, i + 1]))
    relationships.value = relationships.value.map(r => {
      if (!orderById.has(r.id)) return r
      const attrs = attrsOf(r)
      const nextOrder = orderById.get(r.id)
      const nextKind = swapKinds && (r.id === a.id || r.id === b.id)
        ? (r.id === a.id ? kindB : kindA)
        : attrs.kind
      if (attrs.orderBy?.[key] === nextOrder && attrs.kind === nextKind) return r
      return {
        ...r,
        attrs: { ...attrs, ...(nextKind ? { kind: nextKind } : {}), orderBy: { ...(attrs.orderBy ?? {}), [key]: nextOrder } },
      }
    })

    const otherId = partnerIdOf(ordered[targetPos], memberId)
    lastActionDesc.value = `调整婚姻顺序：将【${memberName(memberMap.value, otherId)}】${direction === 'up' ? '上移' : '下移'}为第${targetPos + 1}婚`
  }

  /** 旧数据归一化（remarried、婚序、名分、另一方亲生父母），有变化时替换关系数组 */
  function normalizeUnions() {
    const { relationships: next, changed } = normalizeUnionData(members.value, relationships.value)
    if (changed) relationships.value = next
    return changed
  }

  /** 设为当前选中成员（作为称呼计算与高亮的基准点） */
  function setCurrentMember(member) {
    currentMember.value = member
  }

  /** 当前选中成员是否有子女（生育或收养关系均算） */
  const currentMemberHasChildren = computed(() => {
    const member = currentMember.value
    if (!member) return false
    return relationships.value.some(r => PARENT_FIRST_TYPES.has(r.relationType) && r.memberId === member.id)
  })

  /** 清空当前族谱的全部数据（成员、关系、回收站、当前选中） */
  function clearAll() {
    lastActionDesc.value = `清除图谱（${members.value.length}位成员，${relationships.value.length}条关系）`
    members.value = []
    relationships.value = []
    recycleBin.value = []
    currentMember.value = null
  }

  /** 批量导入成员与关系（如从文件导入、示例数据），追加到现有数据后 */
  function bulkImport(newMembers, newRelationships, desc) {
    lastActionDesc.value = desc ?? `批量导入：${newMembers.length}位成员，${newRelationships.length}条关系`
    members.value = [...members.value, ...newMembers]
    relationships.value = [...relationships.value, ...newRelationships]
    reserveLoadedIds()
    repairSiblingTreeLinks()
    normalizeUnions()
  }

  function reserveLoadedIds() {
    reserveIds(members.value.map(m => m.id))
    reserveIds(relationships.value.map(r => r.id))
  }

  // ── 多族谱支持 ──────────────────────────────────────────────
  /** 从 localStorage 加载某棵族谱的数据，覆盖当前 state；不存在或解析失败时重置为空 */
  function loadTree(id) {
    const raw = localStorage.getItem(`zu_pu_tree_${id}`)
    if (raw) {
      try {
        const data = JSON.parse(raw)
        members.value       = data.members       ?? []
        relationships.value = data.relationships ?? []
        recycleBin.value    = data.recycleBin    ?? []
        kinshipMode.value   = data.kinshipMode   ?? 'default'
        reserveLoadedIds()
        repairSiblingTreeLinks()
        normalizeUnions()
      } catch {
        members.value = []; relationships.value = []; recycleBin.value = []
        kinshipMode.value = 'default'
      }
    } else {
      members.value = []; relationships.value = []; recycleBin.value = []
      kinshipMode.value = 'default'
    }
    currentMember.value = null
  }

  /** 把当前 state 写入 localStorage，落到指定族谱 id 下 */
  function saveTree(id) {
    if (!id) return
    localStorage.setItem(`zu_pu_tree_${id}`, JSON.stringify({
      members:       members.value,
      relationships: relationships.value,
      recycleBin:    recycleBin.value,
      kinshipMode:   kinshipMode.value,
    }))
  }

  return {
    members,
    relationships,
    recycleBin,
    currentMember,
    kinshipMode,
    memberMap,
    currentMemberHasChildren,
    addMember,
    updateMember,
    deleteMember,
    restoreFromRecycle,
    purgeFromRecycle,
    clearRecycleBin,
    addRelationship,
    deleteRelationship,
    updateRelationship,
    moveSpouseRelationship,
    setCurrentMember,
    setKinshipMode,
    clearAll,
    bulkImport,
    loadTree,
    saveTree,
    consumeActionDesc,
    repairSiblingTreeLinks,
    normalizeUnions,
    listParentIdsFor: (memberId) => listParentIds(memberId, relationships.value, memberMap.value),
  }
})
