import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { CHILD_TYPES, Gender, RelationType, UNION_TYPES } from '../config/relationTypes'
import { memberName, relationSentence, relationTypeLabel } from '../utils/relationLabels'
import { listParentIds, syncSiblingOntoParents } from '../domain/siblingTreeLink'
import { attrsOf, DIVORCE_DATE_KEYS, listUnionRelations, marriageOrdinalText, normalizeUnionData, partnerIdOf, withUnionDefaults } from '../domain/unionAttrs'
import { nextId, reserveIds } from '../utils/idGen'

/** 核心族谱数据：成员、关系，以及围绕它们的增删改与多族谱持久化 */
export const useTreeStore = defineStore('tree', () => {
  const members = ref([])
  const relationships = ref([])
  const currentMember = ref(null)
  const titleAliases  = ref({})
  // 最近一次操作的中文描述，供 HistoryPanel 等 UI 展示后即被消费清空
  const lastActionDesc = ref('')

  /** 取出并清空最近一次操作描述（一次性消费，避免重复展示） */
  function consumeActionDesc() {
    const d = lastActionDesc.value
    lastActionDesc.value = ''
    return d
  }

  function coerceTitleAliases(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out = {}
    for (const [code, label] of Object.entries(raw)) {
      if (typeof label === 'string' && label) out[code] = label
    }
    return out
  }

  /** 整体替换家谱称谓别名表 */
  function setTitleAliases(aliases) {
    titleAliases.value = coerceTitleAliases(aliases)
  }

  /** 设置单个 relationCode 的展示别名 */
  function setTitleAlias(code, label) {
    if (!code) return
    const next = { ...titleAliases.value }
    if (typeof label === 'string' && label) next[code] = label
    else delete next[code]
    titleAliases.value = next
  }

  function clearTitleAlias(code) {
    if (!code || !(code in titleAliases.value)) return
    const next = { ...titleAliases.value }
    delete next[code]
    titleAliases.value = next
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

  /** 更新成员字段（memberData.attrs 与原 attrs 浅合并），并同步刷新 currentMember 引用 */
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

      // 若修改的是当前选中成员，同步更新 currentMember 引用
      if (currentMember.value?.id === id) {
        currentMember.value = members.value[index]
      }
    }
  }

  /** 删除成员及其相关关系；误删请用操作历史整树回滚 */
  function deleteMember(id) {
    const target = members.value.find(m => m.id === id)
    const name = target?.name || ''
    const relatedRels = relationships.value.filter(r => r.memberId === id || r.relatedId === id)
    lastActionDesc.value = `删除成员【${name}】（同时删除${relatedRels.length}条关系）`
    members.value = members.value.filter(m => m.id !== id)
    relationships.value = relationships.value.filter(r => r.memberId !== id && r.relatedId !== id)
    if (currentMember.value?.id === id) currentMember.value = null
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
    }, relationships.value)
    relationships.value.push(next)
    lastActionDesc.value = `新增关系：${relationSentence(memberMap.value, next)}`

    if (next.relationType === RelationType.SIBLING) {
      syncSiblingOntoParents(next.memberId, next.relatedId, {
        relationships: relationships.value,
        memberMap: memberMap.value,
        addParentChild: pushParentChildLink,
      })
    }
  }

  /** 删除一条关系 */
  function deleteRelationship(id) {
    const rel = relationships.value.find(r => r.id === id)
    lastActionDesc.value = rel ? `删除关系：${relationSentence(memberMap.value, rel)}` : '删除关系'
    relationships.value = relationships.value.filter(r => r.id !== id)
  }

  /**
   * 更新一条关系的字段（如关系类型）；data.attrs 与原 attrs 浅合并，值为 undefined 的字段删除。
   * 不再是离婚状态时，离婚日期随之清除。
   */
  function updateRelationship(id, data) {
    const idx = relationships.value.findIndex(r => r.id === id)
    if (idx !== -1) {
      const prev = relationships.value[idx]
      const next = { ...prev, ...data }
      if (data.attrs || next.relationType !== RelationType.DIVORCED) {
        const attrs = { ...attrsOf(prev), ...(data.attrs ?? {}) }
        if (next.relationType !== RelationType.DIVORCED) DIVORCE_DATE_KEYS.forEach(k => delete attrs[k])
        Object.keys(attrs).forEach(k => attrs[k] === undefined && delete attrs[k])
        next.attrs = attrs
      }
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
    ;[ordered[pos], ordered[targetPos]] = [ordered[targetPos], ordered[pos]]

    const key = String(memberId)
    const orderById = new Map(ordered.map((r, i) => [r.id, i + 1]))
    relationships.value = relationships.value.map(r => {
      if (!orderById.has(r.id)) return r
      const attrs = attrsOf(r)
      const nextOrder = orderById.get(r.id)
      if (attrs.orderBy?.[key] === nextOrder) return r
      return { ...r, attrs: { ...attrs, orderBy: { ...(attrs.orderBy ?? {}), [key]: nextOrder } } }
    })

    const otherId = partnerIdOf(ordered[targetPos], memberId)
    lastActionDesc.value = `调整婚姻顺序：将【${memberName(memberMap.value, otherId)}】${direction === 'up' ? '上移' : '下移'}为${marriageOrdinalText(targetPos + 1)}`
  }

  /** 补全结合边的婚序默认值（如示例数据只写了配偶边）并清除废弃字段，有变化时替换关系数组 */
  function normalizeUnions() {
    const { relationships: next, changed } = normalizeUnionData(relationships.value)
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
    return relationships.value.some(r => CHILD_TYPES.has(r.relationType) && r.memberId === member.id)
  })

  /** 清空当前族谱的全部数据（成员、关系、当前选中） */
  function clearAll() {
    lastActionDesc.value = `清除图谱（${members.value.length}位成员，${relationships.value.length}条关系）`
    members.value = []
    relationships.value = []
    currentMember.value = null
  }

  /** 批量导入成员与关系（如从文件导入、示例数据），追加到现有数据后 */
  function bulkImport(newMembers, newRelationships, desc) {
    lastActionDesc.value = desc ?? `批量导入：${newMembers.length}位成员，${newRelationships.length}条关系`
    members.value = [...members.value, ...newMembers]
    relationships.value = [...relationships.value, ...newRelationships]
    reserveLoadedIds()
    normalizeUnions()
  }

  function reserveLoadedIds() {
    reserveIds(members.value.map(m => m.id))
    reserveIds(relationships.value.map(r => r.id))
  }

  // ── 多族谱支持 ──────────────────────────────────────────────
  /**
   * 当前内存里的数据来自哪棵树。
   * 供调用方判断「是否还需要从 localStorage 重新加载」——重复加载会把
   * 内存里尚未落盘的改动冲掉（异步 watcher 里尤其容易出现）。
   */
  const loadedTreeId = ref(null)

  /**
   * 「当前这次数据替换由程序发起，不是用户编辑」的一次性标记。
   *
   * loadTree() 直接把 members/relationships 整个换掉，deep watcher 无法区分
   * 「装载」与「用户编辑」。不标记的话，每次页面加载/切树都会被当成编辑，
   * 触发自动 push_tree —— 无人改动却把 trees.updated_at 往前推，
   * 顺带把整棵树所有行的 updated_at 刷成同一时刻（已实测）。
   *
   * 消费方（useCloudSync 的 watcher）读一次就应调用 consumeProgrammaticLoad()，
   * 保证「只豁免紧随其后的那一次同步触发」。
   */
  const programmaticLoad = ref(false)

  /** 读取并清除程序性装载标记 */
  function consumeProgrammaticLoad() {
    if (!programmaticLoad.value) return false
    programmaticLoad.value = false
    return true
  }

  /** 从 localStorage 加载某棵族谱的数据，覆盖当前 state；不存在或解析失败时重置为空 */
  function loadTree(id) {
    loadedTreeId.value = id
    // 先置位再改数据：watcher 在赋值后同步/微任务里触发，必须已能读到标记
    programmaticLoad.value = true
    const raw = localStorage.getItem(`zu_pu_tree_${id}`)
    if (raw) {
      try {
        const data = JSON.parse(raw)
        members.value       = data.members       ?? []
        relationships.value = data.relationships ?? []
        titleAliases.value  = coerceTitleAliases(data.titleAliases)
        reserveLoadedIds()
        normalizeUnions()
      } catch {
        members.value = []; relationships.value = []
        titleAliases.value = {}
      }
    } else {
      members.value = []; relationships.value = []
      titleAliases.value = {}
    }
    currentMember.value = null
    lastActionDesc.value = ''
  }

  /**
   * 用操作历史快照覆盖当前图（不写 lastActionDesc，避免再记一条历史）。
   * 调用方应配合 pauseHistory，防止 watch 误入栈。
   */
  function applyHistorySnapshot(snap) {
    members.value = JSON.parse(JSON.stringify(snap?.members ?? []))
    relationships.value = JSON.parse(JSON.stringify(snap?.relationships ?? []))
    titleAliases.value = coerceTitleAliases(snap?.titleAliases)
    currentMember.value = null
    lastActionDesc.value = ''
    reserveLoadedIds()
    normalizeUnions()
  }

  /**
   * 预览还原：用快照覆盖内存图。
   *
   * 刻意**不**置 programmaticLoad：置了会让 useCloudSync 的 watcher 走
   * 「程序性装载」分支提前返回，于是「跳过一次同步」的抑制标记没人消费、
   * 留到下一次真实编辑，把它静默吞掉。还原这一轮由抑制标记拦住即可。
   *
   * 与 applyHistorySnapshot 的区别：不做 normalizeUnions / reserveLoadedIds
   * —— 快照本身就是一份合法的完整状态，再加工会改掉用户数据。
   */
  function restorePreviewSnapshot(snap) {
    members.value = JSON.parse(JSON.stringify(snap?.members ?? []))
    relationships.value = JSON.parse(JSON.stringify(snap?.relationships ?? []))
    titleAliases.value = { ...(snap?.titleAliases ?? {}) }
  }

  /** 把当前 state 写入 localStorage，落到指定族谱 id 下 */
  function saveTree(id) {
    if (!id) return
    localStorage.setItem(`zu_pu_tree_${id}`, JSON.stringify({
      members:       members.value,
      relationships: relationships.value,
      titleAliases:  titleAliases.value,
    }))
  }

  return {
    members,
    relationships,
    currentMember,
    titleAliases,
    loadedTreeId,
    programmaticLoad,
    consumeProgrammaticLoad,
    memberMap,
    currentMemberHasChildren,
    addMember,
    updateMember,
    deleteMember,
    addRelationship,
    deleteRelationship,
    updateRelationship,
    moveSpouseRelationship,
    setCurrentMember,
    setTitleAliases,
    setTitleAlias,
    clearTitleAlias,
    clearAll,
    bulkImport,
    loadTree,
    saveTree,
    applyHistorySnapshot,
    restorePreviewSnapshot,
    consumeActionDesc,
    normalizeUnions,
    listParentIdsFor: (memberId) => listParentIds(memberId, relationships.value),
  }
})
