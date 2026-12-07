/**
 * 关系类型枚举及分组常量
 * 所有组件/store 统一从此处导入，避免散落定义
 */

// ── 性别枚举 ──────────────────────────────────────────────
export const Gender = Object.freeze({
  MALE:   'male',
  FEMALE: 'female',
})

// ── 关系枚举 ──────────────────────────────────────────────
// 每种事实只有一种存法，且与性别无关（称谓里的父/母、儿/女、兄/弟由成员性别决定）。
export const RelationType = Object.freeze({
  // 亲子：memberId 是父/母，relatedId 是子女
  CHILD:         'child',
  ADOPTED_CHILD: 'adopted_child',
  // 直接同辈边：attrs.elderId 为年长一方的 id，缺省 = 长幼不详
  SIBLING:       'sibling',
  // 两性结合（无方向）
  SPOUSE:        'spouse',
  DIVORCED:      'divorced',
  // 非婚伴侣（非婚生子女的父母之间，不算婚姻）
  PARTNER:       'partner',
})

/** 全部合法关系类型（导入校验、数据库约束与此一致） */
export const RELATION_TYPES = new Set(Object.values(RelationType))

// ── 族谱婚姻制度（trees.marriage_policy）────────────────────
export const MarriagePolicy = Object.freeze({
  PLURAL:   'plural',    // 允许多段婚姻并存
  MONOGAMY: 'monogamy',  // 严格一夫一妻（多段存续仅提示）
})

export function normalizeMarriagePolicy(value) {
  return value === MarriagePolicy.MONOGAMY ? MarriagePolicy.MONOGAMY : MarriagePolicy.PLURAL
}

// ── 分组集合 ──────────────────────────────────────────────

/** 亲子边（memberId 是父/母，relatedId 是子女） */
export const CHILD_TYPES = new Set([RelationType.CHILD, RelationType.ADOPTED_CHILD])

/** 领养关系类型 */
export const ADOPTED_TYPES = new Set([RelationType.ADOPTED_CHILD])

/** 婚姻边（含已离婚） */
export const SPOUSE_TYPES = new Set([RelationType.SPOUSE, RelationType.DIVORCED])

/** 存续中的婚姻边 */
export const ACTIVE_SPOUSE_TYPES = new Set([RelationType.SPOUSE])

/** 所有两性结合边：婚姻（含已离婚）+ 非婚伴侣，共用婚序 attrs.orderBy */
export const UNION_TYPES = new Set([RelationType.SPOUSE, RelationType.DIVORCED, RelationType.PARTNER])

// ── 展示文案 ──────────────────────────────────────────────

/** 关系类型 -> 中文展示文案（不含性别），供操作记录等场景取用 */
export const RELATION_TYPE_LABEL = Object.freeze({
  [RelationType.CHILD]:         '子女',
  [RelationType.ADOPTED_CHILD]: '养子女',
  [RelationType.SIBLING]:       '兄弟姐妹',
  [RelationType.SPOUSE]:        '配偶',
  [RelationType.DIVORCED]:      '前配偶',
  [RelationType.PARTNER]:       '伴侣',
})
