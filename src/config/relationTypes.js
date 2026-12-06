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
  /** 旧数据遗留：加载时归一化为 SPOUSE（婚序改由 attrs.orderBy 表达），新数据不再写入 */
  REMARRIED:        'remarried',
  DIVORCED:         'divorced',
  // 非婚伴侣（非婚生子女的父母之间，不算婚姻）
  PARTNER:          'partner',
})

// ── 婚姻名分（婚姻边 attrs.kind）────────────────────────────
export const MarriageKind = Object.freeze({
  PRINCIPAL:  'principal',   // 正室 / 原配
  SUCCESSOR:  'successor',   // 继室 / 后夫（前一段婚姻结束后续娶续嫁）
  CONCUBINE:  'concubine',   // 侧室 / 妾
  EQUAL:      'equal',       // 平妻
  UXORILOCAL: 'uxorilocal',  // 入赘
  COHABIT:    'cohabit',     // 事实婚姻（未登记 / 未行礼）
})

// ── 子女出身标注（亲子边 attrs.legitimacy，缺省 = 按双方结合关系自动判定）──
export const Legitimacy = Object.freeze({
  LEGITIMATE:   'legitimate',    // 婚生（不显示出身标签）
  SECONDARY:    'secondary',     // 庶出
  ILLEGITIMATE: 'illegitimate',  // 非婚生
})

export const LEGITIMACY_LABEL = Object.freeze({
  [Legitimacy.LEGITIMATE]:   '婚生',
  [Legitimacy.SECONDARY]:    '庶出',
  [Legitimacy.ILLEGITIMATE]: '非婚生',
})

/** 名分 -> 展示文案，按配偶一方性别区分 */
export const MARRIAGE_KIND_LABEL = Object.freeze({
  [MarriageKind.PRINCIPAL]:  { female: '正室', male: '原配' },
  [MarriageKind.SUCCESSOR]:  { female: '继室', male: '后夫' },
  [MarriageKind.CONCUBINE]:  { female: '侧室', male: '侧室' },
  [MarriageKind.EQUAL]:      { female: '平妻', male: '平夫' },
  [MarriageKind.UXORILOCAL]: { female: '入赘', male: '入赘' },
  [MarriageKind.COHABIT]:    { female: '事实婚姻', male: '事实婚姻' },
})

// ── 族谱婚姻制度（trees.marriage_policy）────────────────────
export const MarriagePolicy = Object.freeze({
  PLURAL:   'plural',    // 允许多段婚姻并存
  MONOGAMY: 'monogamy',  // 严格一夫一妻（多段存续仅提示）
})

export function normalizeMarriagePolicy(value) {
  return value === MarriagePolicy.MONOGAMY ? MarriagePolicy.MONOGAMY : MarriagePolicy.PLURAL
}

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

/** 所有两性结合边：婚姻（含已离婚）+ 非婚伴侣，共用婚序 attrs.orderBy */
export const UNION_TYPES = new Set([
  RelationType.SPOUSE, RelationType.REMARRIED, RelationType.DIVORCED, RelationType.PARTNER,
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
  [RelationType.PARTNER]:          '伴侣',
})
