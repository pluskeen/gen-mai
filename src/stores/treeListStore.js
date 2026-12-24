import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { normalizeMarriagePolicy } from '../config/relationTypes'

export const useTreeListStore = defineStore('tree-list', () => {
  // 族谱元数据列表（不含成员数据，数据分开存在 localStorage）
  // [{ id, name, createdAt, dateCalendar?, marriagePolicy?, myRole?, ownerUserId?, ownerName? }]
  //
  // myRole：缺省视为 owner（兼容旧 persist）；协作只有「可编辑」一种角色。
  //
  // ownerUserId：这棵树归属哪个账号。
  //   - 字符串 = 已属于该账号（登录状态下创建，或从云端拉回）
  //   - null   = 草稿：未登录时创建、从未上传，不属于任何账号
  // 这个字段是「登录时怎么处置本地树」的唯一判据，不再依赖「云端有没有」去猜。
  //
  // ownerName：共享树创建者展示名（离开确认文案缓存；可缺省，离开时再拉 getTreeOwner）。
  const trees       = ref([])
  const activeTreeId = ref(null)

  const activeTree = computed(() =>
    trees.value.find(t => t.id === activeTreeId.value) ?? null
  )

  /** 当前激活族谱的协作角色（缺省 owner） */
  const activeMyRole = computed(() => activeTree.value?.myRole || 'owner')

  /** 我拥有的族谱（缺省无 myRole 也算 owner） */
  const ownedTrees = computed(() =>
    trees.value.filter(t => !t.myRole || t.myRole === 'owner')
  )

  /** 共享给我的族谱（协作者一律可编辑） */
  const sharedTrees = computed(() =>
    trees.value.filter(t => t.myRole === 'editor')
  )

  /** 生成一个不与现有族谱冲突的随机 id */
  function _genId() {
    return `tree_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  }

  /**
   * 同一账号下是否已有同名族谱（重名判定与数据库 trees_user_name_unique 一致）。
   *
   * 只看「我自己拥有的树」：共享给我的树归属别人，不受我的命名约束；
   * 草稿（ownerUserId 为 null）没有账号，也就还没有云端唯一性可言，不参与比对。
   *
   * @param {string} name 待用名称
   * @param {{ excludeId?: string, ownerUserId?: string|null }} [options]
   *   excludeId 改名时排除自己；ownerUserId 不传则按当前激活树的归属推断
   * @returns {boolean}
   */
  function hasTreeNameConflict(name, { excludeId = null, ownerUserId } = {}) {
    const target = String(name ?? '').trim()
    if (!target) return false

    // 未显式传入时，按「当前这棵树归属谁」判断：改名场景天然是同账号内比对
    const owner = ownerUserId === undefined
      ? (trees.value.find(t => t.id === excludeId)?.ownerUserId ?? null)
      : ownerUserId
    // 草稿之间不做约束（都还没有云端行）
    if (!owner) return false

    return trees.value.some(t => {
      if (t.id === excludeId) return false
      // 只比我拥有的树：共享树归属别人
      if (t.myRole && t.myRole !== 'owner') return false
      // 不同账号的树互不影响（数据库约束是 (user_id, name)）
      if (t.ownerUserId !== owner) return false
      return String(t.name ?? '').trim() === target
    })
  }

  /**
   * 新建族谱，返回新树 id
   * @param {string} name
   * @param {{ dateCalendar?: 'solar'|'lunar', marriagePolicy?: string, ownerUserId?: string|null }} options
   *   ownerUserId 传入当前登录账号则为「已归属」，省略/null 则为「草稿」（不属于任何账号）。
   */
  function createTree(name = '新建族谱', { dateCalendar = 'solar', marriagePolicy, ownerUserId = null } = {}) {
    const id = _genId()
    trees.value.push({
      id,
      name: name.trim() || '新建族谱',
      createdAt: new Date().toISOString(),
      dateCalendar: dateCalendar === 'lunar' ? 'lunar' : 'solar',
      marriagePolicy: normalizeMarriagePolicy(marriagePolicy),
      myRole: 'owner',
      ownerUserId,
    })
    return id
  }

  /** 是否为草稿树（未登录创建、从未归属任何账号） */
  function isDraft(tree) {
    return !tree?.ownerUserId
  }

  /** 把草稿树认领到某个账号 */
  function claimTree(id, userId) {
    const t = trees.value.find(x => x.id === id)
    if (t && userId) t.ownerUserId = userId
  }

  /**
   * 重命名族谱
   */
  function renameTree(id, name) {
    const t = trees.value.find(t => t.id === id)
    if (t && name.trim()) t.name = name.trim()
  }

  /**
   * 更新族谱设置（名称、日期偏好、婚姻制度等）
   */
  function updateTreeSettings(id, { name, dateCalendar, marriagePolicy } = {}) {
    const t = trees.value.find(t => t.id === id)
    if (!t) return
    if (typeof name === 'string' && name.trim()) t.name = name.trim()
    if (dateCalendar === 'lunar' || dateCalendar === 'solar') {
      t.dateCalendar = dateCalendar
    }
    if (marriagePolicy) t.marriagePolicy = normalizeMarriagePolicy(marriagePolicy)
  }

  /** 当前激活族谱的日期录入偏好 */
  const activeDateCalendar = computed(() =>
    activeTree.value?.dateCalendar === 'lunar' ? 'lunar' : 'solar'
  )

  /** 当前激活族谱的婚姻制度（旧族谱无此字段时视为允许多段并存） */
  const activeMarriagePolicy = computed(() =>
    normalizeMarriagePolicy(activeTree.value?.marriagePolicy)
  )

  /**
   * 清除族谱本地数据（数据 / 历史 / 云端时间戳 / 已提交基线）
   */
  function clearTreeLocalData(id) {
    localStorage.removeItem(`zu_pu_tree_${id}`)
    localStorage.removeItem(`zu_pu_history_${id}`)
    localStorage.removeItem(`zu_pu_cloud_ts_${id}`)
    localStorage.removeItem(`zu_pu_cloud_hash_${id}`)
    localStorage.removeItem(`zu_pu_cloud_dirty_${id}`)
    localStorage.removeItem(`zu_pu_submitted_base_${id}`)
    localStorage.removeItem(`zu_pu_rejected_seen_${id}`)
    localStorage.removeItem(`zu_pu_accepted_subs_${id}`)
    localStorage.removeItem(`zu_pu_rejected_subs_${id}`)
  }

  /**
   * 删除族谱（同时清除对应 localStorage 数据）
   */
  function deleteTree(id) {
    trees.value = trees.value.filter(t => t.id !== id)
    clearTreeLocalData(id)
    // 如果删的是当前激活树，切到第一棵或置空
    if (activeTreeId.value === id) {
      activeTreeId.value = trees.value[0]?.id ?? null
    }
  }

  /**
   * 切换激活族谱
   */
  function switchTree(id) {
    if (trees.value.some(t => t.id === id)) {
      activeTreeId.value = id
    }
  }

  /**
   * 若 id 不存在则添加（用于合并云端族谱列表）；已存在时仅可选更新 myRole
   */
  function addTreeIfAbsent(id, name, createdAt, { dateCalendar = 'solar', marriagePolicy, myRole, ownerUserId = null, ownerName = null } = {}) {
    const existing = trees.value.find(t => t.id === id)
    if (existing) {
      if (myRole) existing.myRole = myRole
      // 云端已有的树必然归属某个账号（自己或他人），补上归属
      if (ownerUserId) existing.ownerUserId = ownerUserId
      if (ownerName) existing.ownerName = ownerName
      return
    }
    trees.value.push({
      id,
      name,
      createdAt,
      dateCalendar: dateCalendar === 'lunar' ? 'lunar' : 'solar',
      marriagePolicy: normalizeMarriagePolicy(marriagePolicy),
      ...(myRole ? { myRole } : {}),
      ownerUserId,
      ...(ownerName ? { ownerName } : {}),
    })
  }

  /** 更新已存在族谱的协作角色 */
  function setTreeRole(id, role) {
    const t = trees.value.find(t => t.id === id)
    if (t) t.myRole = role
  }

  /** 缓存共享树创建者展示名（离开确认文案） */
  function setOwnerName(id, ownerName) {
    const t = trees.value.find(t => t.id === id)
    if (t && ownerName) t.ownerName = ownerName
  }

  /** 清空族谱列表与当前激活项（如登出后重置本地状态） */
  function resetAll() {
    trees.value = []
    activeTreeId.value = null
  }

  return {
    trees,
    activeTreeId,
    activeTree,
    activeMyRole,
    ownedTrees,
    sharedTrees,
    activeDateCalendar,
    activeMarriagePolicy,
    createTree,
    hasTreeNameConflict,
    renameTree,
    updateTreeSettings,
    clearTreeLocalData,
    deleteTree,
    switchTree,
    addTreeIfAbsent,
    setTreeRole,
    setOwnerName,
    isDraft,
    claimTree,
    resetAll,
  }
}, { persist: true })
