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
export const RelationType = Object.freeze({
  // 父母（memberId 是子辈，relatedId 是长辈）
  FATHER:           'father',
  MOTHER:           'mother',
  // 子女（memberId 是长辈，relatedId 是子辈）
  SON:              'son',
  DAUGHTER:         'daughter',
  ADOPTED_SON:      'adopted_son',
  ADOPTED_DAUGHTER: 'adopted_daughter',
  // 兄弟姐妹
  ELDER_BROTHER:    'elder_brother',
  YOUNGER_BROTHER:  'younger_brother',
  ELDER_SISTER:     'elder_sister',
  YOUNGER_SISTER:   'younger_sister',
  // 配偶
  SPOUSE:           'spouse',
  REMARRIED:        'remarried',
  DIVORCED:         'divorced',
})

// ── 分组集合 ──────────────────────────────────────────────

/** 所有亲子关系类型（布局和连线共用） */
export const CHILD_TYPES = new Set([
  RelationType.FATHER, RelationType.MOTHER,
  RelationType.SON, RelationType.DAUGHTER,
  RelationType.ADOPTED_SON, RelationType.ADOPTED_DAUGHTER,
])

/**
 * memberId 是长辈一方的类型
 * （即 relatedId 为子辈）
 */
export const PARENT_FIRST_TYPES = new Set([
  RelationType.SON, RelationType.DAUGHTER,
  RelationType.ADOPTED_SON, RelationType.ADOPTED_DAUGHTER,
])

/**
 * memberId 是子辈一方的类型
 * （即 relatedId 为父辈）
 */
export const CHILD_FIRST_TYPES = new Set([
  RelationType.FATHER, RelationType.MOTHER,
])

/** 领养关系类型 */
export const ADOPTED_TYPES = new Set([
  RelationType.ADOPTED_SON, RelationType.ADOPTED_DAUGHTER,
])

/** 直接同辈边关系类型（不经共同父母记录的兄弟姐妹关系） */
export const SIBLING_TYPES = new Set([
  RelationType.ELDER_BROTHER, RelationType.YOUNGER_BROTHER,
  RelationType.ELDER_SISTER, RelationType.YOUNGER_SISTER,
])

/** 所有配偶关系类型（含已离婚） */
export const SPOUSE_TYPES = new Set([
  RelationType.SPOUSE, RelationType.REMARRIED, RelationType.DIVORCED,
])

/** 存续中的配偶关系类型（不含已离婚） */
export const ACTIVE_SPOUSE_TYPES = new Set([
  RelationType.SPOUSE, RelationType.REMARRIED,
])

// ── 展示文案 ──────────────────────────────────────────────

/** 关系类型 -> 中文展示文案，供操作记录、关系描述句等场景统一取用 */
export const RELATION_TYPE_LABEL = Object.freeze({
  [RelationType.FATHER]:           '爸爸',
  [RelationType.MOTHER]:           '妈妈',
  [RelationType.SON]:              '儿子',
  [RelationType.DAUGHTER]:         '女儿',
  [RelationType.ADOPTED_SON]:      '养子',
  [RelationType.ADOPTED_DAUGHTER]: '养女',
  [RelationType.ELDER_BROTHER]:    '哥哥',
  [RelationType.YOUNGER_BROTHER]:  '弟弟',
  [RelationType.ELDER_SISTER]:     '姐姐',
  [RelationType.YOUNGER_SISTER]:   '妹妹',
  [RelationType.SPOUSE]:           '配偶',
  [RelationType.REMARRIED]:        '再婚配偶',
  [RelationType.DIVORCED]:         '前配偶',
})
