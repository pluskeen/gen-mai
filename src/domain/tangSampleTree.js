/**
 * 唐朝近支示例族谱（李渊 → 世民 → 李治 → 李显一支，含建成旁系）。
 * 头像资源：/avatars/tang/*.webp（160×160，树内圆形裁切，海报 3× 导出仍够用）
 * 关系存法与当前模型一致：族人侧亲子边 + attrs.otherParentId；外来配偶不写镜像亲子边。
 */
import { Gender, RelationType } from '../config/relationTypes'
import { nextId } from '../utils/idGen'
import { normalizeUnionData } from './unionAttrs'

const AVATAR = (file) => `/avatars/tang/${file}`

function nowIso() {
  return new Date().toISOString()
}

/**
 * @returns {{ members: object[], rels: object[] }}
 */
export function buildTangSampleData() {
  const members = []
  const rels = []
  const byKey = {}

  function addMember(key, data) {
    const id = nextId()
    const member = {
      id,
      birthDateLunar: '',
      deathDateLunar: '',
      avatar: '',
      phones: [],
      notes: '',
      isSpouseMember: false,
      attrs: {},
      createdAt: nowIso(),
      updatedAt: nowIso(),
      ...data,
    }
    members.push(member)
    byKey[key] = member
    return member
  }

  function addSpouse(aKey, bKey) {
    rels.push({
      id: nextId(),
      memberId: byKey[aKey].id,
      relatedId: byKey[bKey].id,
      relationType: RelationType.SPOUSE,
      attrs: {},
      createdAt: nowIso(),
    })
  }

  /** 族人父/母 → 子女；另一方（通常为外来配偶）记在 otherParentId */
  function addChild(parentKey, childKey, otherParentKey) {
    rels.push({
      id: nextId(),
      memberId: byKey[parentKey].id,
      relatedId: byKey[childKey].id,
      relationType: RelationType.CHILD,
      attrs: {
        otherParentId: otherParentKey ? byKey[otherParentKey].id : null,
      },
      createdAt: nowIso(),
    })
  }

  // ── Gen1 ──────────────────────────────────────────────
  addMember('李渊', {
    name: '李渊',
    gender: Gender.MALE,
    birthDate: '0566-01-01',
    deathDate: '0635-06-25',
    isDeceased: true,
    avatar: AVATAR('li-yuan.webp'),
    notes: '唐高祖',
  })
  addMember('窦氏', {
    name: '窦氏',
    gender: Gender.FEMALE,
    birthDate: '0569-01-01',
    deathDate: '0613-01-01',
    isDeceased: true,
    isSpouseMember: true,
    avatar: AVATAR('dou-shi.webp'),
    notes: '太穆皇后',
  })

  // ── Gen2 ──────────────────────────────────────────────
  addMember('李建成', {
    name: '李建成',
    gender: Gender.MALE,
    birthDate: '0589-01-01',
    deathDate: '0626-07-02',
    isDeceased: true,
    avatar: AVATAR('li-jiancheng.webp'),
    notes: '隐太子',
  })
  addMember('郑观音', {
    name: '郑观音',
    gender: Gender.FEMALE,
    birthDate: '0590-01-01',
    deathDate: '0626-07-02',
    isDeceased: true,
    isSpouseMember: true,
    avatar: AVATAR('zheng-guanyin.webp'),
  })
  addMember('李世民', {
    name: '李世民',
    gender: Gender.MALE,
    birthDate: '0598-01-28',
    deathDate: '0649-07-10',
    isDeceased: true,
    avatar: AVATAR('li-shimin.webp'),
    notes: '唐太宗',
  })
  addMember('长孙氏', {
    name: '长孙氏',
    gender: Gender.FEMALE,
    birthDate: '0601-01-01',
    deathDate: '0636-07-28',
    isDeceased: true,
    isSpouseMember: true,
    avatar: AVATAR('zhangsun.webp'),
    notes: '文德皇后',
  })
  addMember('李元吉', {
    name: '李元吉',
    gender: Gender.MALE,
    birthDate: '0603-01-01',
    deathDate: '0626-07-02',
    isDeceased: true,
    avatar: AVATAR('li-yuanji.webp'),
    notes: '巢刺王',
  })

  // ── Gen3 ──────────────────────────────────────────────
  addMember('李承宗', {
    name: '李承宗',
    gender: Gender.MALE,
    birthDate: '0610-01-01',
    deathDate: '0631-01-01',
    isDeceased: true,
    avatar: AVATAR('li-chengzong.webp'),
  })
  addMember('李承乾', {
    name: '李承乾',
    gender: Gender.MALE,
    birthDate: '0619-01-01',
    deathDate: '0645-01-01',
    isDeceased: true,
    avatar: AVATAR('li-chengqian.webp'),
    notes: '恒山王',
  })
  addMember('李泰', {
    name: '李泰',
    gender: Gender.MALE,
    birthDate: '0620-01-01',
    deathDate: '0653-01-01',
    isDeceased: true,
    avatar: AVATAR('li-tai.webp'),
    notes: '濮王',
  })
  addMember('城阳公主', {
    name: '城阳公主',
    gender: Gender.FEMALE,
    birthDate: '0622-01-01',
    deathDate: '0670-01-01',
    isDeceased: true,
    avatar: AVATAR('chengyang.webp'),
  })
  addMember('李治', {
    name: '李治',
    gender: Gender.MALE,
    birthDate: '0628-06-21',
    deathDate: '0683-12-27',
    isDeceased: true,
    avatar: AVATAR('li-zhi.webp'),
    notes: '唐高宗',
  })
  addMember('武则天', {
    name: '武则天',
    gender: Gender.FEMALE,
    birthDate: '0624-02-17',
    deathDate: '0705-12-16',
    isDeceased: true,
    isSpouseMember: true,
    avatar: AVATAR('wu-zetian.webp'),
    notes: '则天皇后',
  })

  // ── Gen4 ──────────────────────────────────────────────
  addMember('李弘', {
    name: '李弘',
    gender: Gender.MALE,
    birthDate: '0652-01-01',
    deathDate: '0675-01-01',
    isDeceased: true,
    avatar: AVATAR('li-hong.webp'),
    notes: '孝敬皇帝',
  })
  addMember('李显', {
    name: '李显',
    gender: Gender.MALE,
    birthDate: '0656-11-26',
    deathDate: '0710-07-03',
    isDeceased: true,
    avatar: AVATAR('li-xian.webp'),
    notes: '唐中宗',
  })
  addMember('太平公主', {
    name: '太平公主',
    gender: Gender.FEMALE,
    birthDate: '0665-01-01',
    deathDate: '0713-01-01',
    isDeceased: true,
    avatar: AVATAR('taiping.webp'),
  })

  // ── 婚姻 ──────────────────────────────────────────────
  addSpouse('李渊', '窦氏')
  addSpouse('李建成', '郑观音')
  addSpouse('李世民', '长孙氏')
  addSpouse('李治', '武则天')

  // ── 亲子（仅族人侧边） ────────────────────────────────
  for (const c of ['李建成', '李世民', '李元吉']) addChild('李渊', c, '窦氏')
  addChild('李建成', '李承宗', '郑观音')
  for (const c of ['李承乾', '李泰', '李治']) addChild('李世民', c, '长孙氏')
  addChild('李世民', '城阳公主', '长孙氏')
  for (const c of ['李弘', '李显']) addChild('李治', c, '武则天')
  addChild('李治', '太平公主', '武则天')

  const { relationships } = normalizeUnionData(rels)
  return { members, rels: relationships }
}
