/**
 * 示例族谱生成：按种子可复现地生成成员与关系（含可选的多妻 / 非婚伴侣等民间情形）。
 * 依赖 sampleData 素材，供 SampleDialog 使用，可单独测试。
 *
 * 输出结构与 treeStore.addMember / relationships.attrs 约定对齐：
 * - 成员含 lunar / isSpouseMember / attrs 等默认字段
 * - 亲子边：仅族人侧保留，attrs.otherParentId 指向外来另一方（或不详 null）
 * - 结合边：经 normalizeUnionData 补齐双方 orderBy；divorced 可带 divorceDate
 */
import { CHILD_TYPES, Gender, RelationType, UNION_TYPES } from '../config/relationTypes'
import {
  ANCESTOR_BIRTH,
  ANCESTOR_BIRTH_DEFAULT,
  FEMALE_CHARS,
  FEMALE_SURNAMES,
  GEN_CHARS,
  MALE_CHARS,
  SAMPLE_PRESETS,
  SURNAMES,
} from '../config/sampleData'
import { nextId } from '../utils/idGen'
import { AVATAR_STYLES, pickPresetAvatarSrc } from './avatarPresets'
import { normalizeUnionData } from './unionAttrs'

export { SAMPLE_PRESETS }

// -- 目标人数收敛：每对夫妻子女数期望值的取值范围与相关期望系数 --
// 系数均对应生成逻辑（下方 generate() 内）中使用的同一批概率，保持两处口径一致
export const AVG_CHILDREN_MIN = 0.3
export const AVG_CHILDREN_MAX = 6
const MARRY_RATE = 0.92                          // 对应 8% 未婚分支
const REMARRY_EXTRA_RATE = 0.1 * 0.7             // 离婚后再婚，多出一位配偶成员
const DAUGHTER_GRANDKID_BONUS = 0.5 * 0.28 * 1.5 // 女儿产生"展示孙辈"的期望人数（仅非末代）
const ADOPT_BONUS = 0.08                         // 每对夫妻额外领养一人的概率
const NEXT_COUPLE_RATE = 0.5 * MARRY_RATE        // 儿子成婚后成为下一代夫妇的期望概率
const NON_LAST_CHILD_WEIGHT = 1 + MARRY_RATE * (1 + REMARRY_EXTRA_RATE) + DAUGHTER_GRANDKID_BONUS
const LAST_CHILD_WEIGHT = 1

/** Mulberry32：给定 seed 得到 [0,1) 浮点随机源 */
export function createRng(seed = Date.now()) {
  let t = (Number(seed) >>> 0) || 1
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

// 给定起始夫妇数/起始人数/剩余代数/每对夫妻子女数期望值，估算最终总人数
export function estimateFinalTotal(startCouples, startMembers, remainingLevels, avgChildren) {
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

const clamp = (v, min, max) => Math.min(Math.max(v, min), max)

function shuffleInPlace(arr, random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/**
 * @param {number} generations
 * @param {number} targetCount
 * @param {{ includeFolk?: boolean, seed?: number }} [options]
 */
export function buildSampleData(generations, targetCount, { includeFolk = false, seed } = {}) {
  const random = createRng(seed ?? Date.now())
  const pick = arr => arr[Math.floor(random() * arr.length)]
  const randInt = (min, max) => {
    if (max < min) return min
    return min + Math.floor(random() * (max - min + 1))
  }

  const members = []
  const rels = []
  const memberById = new Map()
  const NOW = new Date().getFullYear()

  const surname = pick(SURNAMES)
  const genChars = shuffleInPlace([...GEN_CHARS], random).slice(0, generations + 2)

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
      if (gender === Gender.MALE) return sn + (genChars[gen] ?? genChars[0]) + pick(MALE_CHARS)
      return sn + pick(FEMALE_CHARS) + pick(FEMALE_CHARS)
    })
  }

  // 生成外来配偶（异姓）名
  function makeSpouseName(gender, gen, excludeSurname) {
    const pool = [...SURNAMES, ...FEMALE_SURNAMES].filter(s => s !== excludeSurname)
    return pickUniqueName(() => {
      const sn = pick(pool)
      if (gender === Gender.MALE) return sn + (genChars[gen] ?? genChars[0]) + pick(MALE_CHARS)
      return sn + pick(FEMALE_CHARS) + pick(FEMALE_CHARS)
    })
  }

  // -- 年龄 -> 已故概率 --
  function calcDeceased(birthYear) {
    const age = NOW - birthYear
    if (age > 90) return random() < 0.97
    if (age > 80) return random() < 0.75
    if (age > 70) return random() < 0.35
    if (age > 60) return random() < 0.12
    if (age > 50) return random() < 0.04
    return false
  }

  function formatYmd(year, month, day) {
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }

  function randDate(year) {
    const y = clamp(year, 1, NOW)
    const month = randInt(1, 12)
    const day = randInt(1, new Date(y, month, 0).getDate())
    return formatYmd(y, month, day)
  }

  /** 保证日期严格晚于 notBefore（用于避免同岁夹紧后父母晚于子女的 W2） */
  function randDateAfter(year, notBefore) {
    let date = randDate(year)
    if (!notBefore || date > notBefore) return date
    const base = new Date(`${notBefore}T00:00:00`)
    if (Number.isNaN(base.getTime())) return date
    base.setDate(base.getDate() + 1)
    const y = base.getFullYear()
    const m = base.getMonth() + 1
    const d = base.getDate()
    if (y > NOW) return notBefore
    return formatYmd(y, m, d)
  }

  /** 死亡日必须晚于出生年且不晚于今年，避免 W3 */
  function calcDeathDate(birthYear) {
    const age = NOW - birthYear
    if (age <= 1) return randDate(NOW)
    let minDeathAge
    if (age > 90) minDeathAge = 75
    else if (age > 80) minDeathAge = 70
    else if (age > 70) minDeathAge = 65
    else minDeathAge = 55
    const maxDeathAge = age - 1
    minDeathAge = clamp(minDeathAge, 1, maxDeathAge)
    return randDate(birthYear + randInt(minDeathAge, maxDeathAge))
  }

  function latestBirthDate(ids) {
    let latest = null
    for (const id of ids) {
      const d = memberById.get(id)?.birthDate
      if (d && (!latest || d > latest)) latest = d
    }
    return latest
  }

  /** 离婚日夹在双方成年之后、去世之前，避免 W7 */
  function makeDivorceDate(aId, bId) {
    const a = memberById.get(aId)
    const b = memberById.get(bId)
    const births = [a?.birthDate, b?.birthDate].filter(Boolean).sort()
    const deaths = [a?.deathDate, b?.deathDate].filter(Boolean).sort()
    const earliest = births[births.length - 1] // 较晚出生者
    if (!earliest) return undefined
    const birthYear = Number(earliest.slice(0, 4))
    let lo = birthYear + 18
    let hi = NOW - 1
    if (deaths[0]) hi = Math.min(hi, Number(deaths[0].slice(0, 4)) - 1)
    if (hi < lo) return undefined
    return randDate(randInt(lo, hi))
  }

  // -- 成员工厂（字段与 treeStore.addMember 默认值对齐） --
  function makeMember(gender, gen, birthYear, extra = {}) {
    const { customSurname, customName, isSpouseMember = false, notBefore = null, ...restExtra } = extra
    const year = clamp(birthYear, 1850, NOW)
    const id = nextId()
    const deceased = calcDeceased(year)
    const birthDate = randDateAfter(year, notBefore)
    const member = {
      id,
      name: customName ?? makeName(gender, gen, customSurname ?? null),
      gender,
      birthDate,
      deathDate: deceased ? calcDeathDate(year) : '',
      birthDateLunar: '',
      deathDateLunar: '',
      isDeceased: deceased,
      avatar: '',
      phones: [],
      notes: '',
      isSpouseMember: !!isSpouseMember,
      attrs: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...restExtra,
    }
    // 若死亡日被随机到不晚于出生日，清空去世标记（极端同年夹紧）
    if (member.deathDate && member.deathDate <= member.birthDate) {
      member.deathDate = ''
      member.isDeceased = false
    }
    members.push(member)
    memberById.set(id, member)
    return id
  }

  function addRel(memberId, relatedId, relationType, attrs) {
    rels.push({
      id: nextId(),
      memberId,
      relatedId,
      relationType,
      attrs: attrs ? { ...attrs } : {},
      createdAt: new Date().toISOString(),
    })
  }

  function markDivorced(relIndex, aId, bId) {
    const divorceDate = makeDivorceDate(aId, bId)
    rels[relIndex].relationType = RelationType.DIVORCED
    rels[relIndex].attrs = {
      ...(rels[relIndex].attrs ?? {}),
      ...(divorceDate ? { divorceDate } : {}),
    }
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
      // 父母过年轻或已近「今天」则不再往下生，避免未来出生年被夹成同年引发 W2
      if (fatherBirth > NOW - 16) continue

      // 婚育年龄 23-30，子女间隔 2-4 年；子女年份不超过今年
      let firstBirth = fatherBirth + randInt(23, 30)
      firstBirth = clamp(firstBirth, fatherBirth + 16, NOW)
      const parentFloor = latestBirthDate([fatherId, motherId].filter(Boolean))

      // 年代修正：1970 前多孩，1985 后独生子女政策
      let maxKids = baseMaxKids
      if (firstBirth < 1970) maxKids = Math.min(baseMaxKids + 1, 12)
      else if (firstBirth > 1985) maxKids = Math.min(baseMaxKids, 2)
      maxKids = Math.max(maxKids, isLast ? 0 : 1)

      let count = isLast ? randInt(0, maxKids) : randInt(1, maxKids)
      // 若第一胎年份已顶到 NOW，后续间隔无法展开则减少胎次
      if (firstBirth >= NOW) count = Math.min(count, 1)

      // -- 本婚子女（随父姓） --
      for (let i = 0; i < count; i++) {
        const gender = random() < 0.5 ? Gender.MALE : Gender.FEMALE
        const childBirth = clamp(firstBirth + i * randInt(2, 4), fatherBirth + 16, NOW)
        const childId = makeMember(gender, gen, childBirth, {
          customSurname: fatherSurname,
          notBefore: parentFloor,
        })
        addRel(fatherId, childId, RelationType.CHILD)
        if (motherId) addRel(motherId, childId, RelationType.CHILD)

        if (isLast) continue

        // 未婚（8%）；本人过年轻也不再婚配
        if (childBirth > NOW - 18 || random() < 0.08) continue

        const spBirth = clamp(childBirth + randInt(-3, 3), 1850, NOW)

        if (gender === Gender.MALE) {
          // 儿媳妇用异姓
          const wifeId = makeMember(Gender.FEMALE, gen, spBirth, {
            customName: makeSpouseName(Gender.FEMALE, gen, fatherSurname),
            isSpouseMember: true,
          })
          addRel(childId, wifeId, RelationType.SPOUSE)
          const wifeRelIndex = rels.length - 1

          // 离婚（10%）-> 正婚改为 divorced -> 70% 概率再婚
          if (random() < 0.1) {
            markDivorced(wifeRelIndex, childId, wifeId)
            if (random() < 0.7) {
              const rmBirth = childBirth + randInt(-3, 5)
              const rmWifeId = makeMember(Gender.FEMALE, gen, rmBirth, {
                customName: makeSpouseName(Gender.FEMALE, gen, fatherSurname),
                isSpouseMember: true,
              })
              addRel(childId, rmWifeId, RelationType.SPOUSE)
              nextPairs.push({ fatherId: childId, motherId: rmWifeId, fatherBirth: childBirth, fatherSurname })
            } else {
              nextPairs.push({ fatherId: childId, motherId: null, fatherBirth: childBirth, fatherSurname })
            }
          } else {
            nextPairs.push({ fatherId: childId, motherId: wifeId, fatherBirth: childBirth, fatherSurname })
            // 民间情形：另娶一房（多段存续婚姻）/ 另有非婚伴侣，各自再有一房子女（继母、同父异母、非婚生）
            if (includeFolk && random() < 0.22) {
              const folkBirth = childBirth + randInt(-2, 6)
              const folkId = makeMember(Gender.FEMALE, gen, folkBirth, {
                customName: makeSpouseName(Gender.FEMALE, gen, fatherSurname),
                isSpouseMember: true,
              })
              const asPartner = random() < 0.35
              addRel(childId, folkId, asPartner ? RelationType.PARTNER : RelationType.SPOUSE)
              nextPairs.push({ fatherId: childId, motherId: folkId, fatherBirth: childBirth, fatherSurname })
            }
          }
        }

        if (gender === Gender.FEMALE) {
          const husbBirth = childBirth + randInt(-3, 3)
          const husbSurname = pick([...SURNAMES, ...FEMALE_SURNAMES].filter(s => s !== fatherSurname))
          const husbId = makeMember(Gender.MALE, gen, husbBirth, { customSurname: husbSurname, isSpouseMember: true })
          addRel(childId, husbId, RelationType.SPOUSE)
          const husbRelIndex = rels.length - 1

          // 离婚（10%）
          let activeHusbId = husbId
          let activeHusbSurname = husbSurname
          if (random() < 0.1) {
            markDivorced(husbRelIndex, childId, husbId)
            activeHusbId = null
            if (random() < 0.7) {
              // 再婚
              const rmHusbBirth = childBirth + randInt(-3, 5)
              const rmHusbSurname = pick([...SURNAMES, ...FEMALE_SURNAMES].filter(s => s !== fatherSurname))
              const rmHusbId = makeMember(Gender.MALE, gen, rmHusbBirth, { customSurname: rmHusbSurname, isSpouseMember: true })
              addRel(childId, rmHusbId, RelationType.SPOUSE)
              activeHusbId = rmHusbId
              activeHusbSurname = rmHusbSurname
            }
          }

          // 28% 展示孙辈（需有现任配偶，且女儿已达育龄）
          if (activeHusbId && childBirth <= NOW - 24 && random() < 0.28) {
            const femCount = randInt(1, Math.min(maxKids, 2))
            const gcFloor = latestBirthDate([childId, activeHusbId])
            for (let j = 0; j < femCount; j++) {
              const gcBirth = clamp(childBirth + randInt(24, 30) + j * randInt(2, 3), childBirth + 16, NOW)
              const gcGender = random() < 0.5 ? Gender.MALE : Gender.FEMALE
              const gcId = makeMember(gcGender, gen + 1, gcBirth, {
                customSurname: activeHusbSurname,
                notBefore: gcFloor,
              })
              addRel(childId, gcId, RelationType.CHILD)
              addRel(activeHusbId, gcId, RelationType.CHILD)
            }
          }
        }
      }

      // -- 领养（8%）--
      if (fatherBirth <= NOW - 24 && random() < 0.08) {
        const adoptBirth = clamp(fatherBirth + randInt(24, 32), fatherBirth + 16, NOW)
        const adoptGender = random() < 0.5 ? Gender.MALE : Gender.FEMALE
        const adoptId = makeMember(adoptGender, gen, adoptBirth, {
          customSurname: fatherSurname,
          notBefore: parentFloor,
        })
        addRel(fatherId, adoptId, RelationType.ADOPTED_CHILD)
        if (motherId) addRel(motherId, adoptId, RelationType.ADOPTED_CHILD)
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

  // 后处理：外来配偶不画亲子边，改为在族人一方的亲子边上用 attrs.otherParentId 指明另一方，
  // 另一方不存在时明确记为 null（不详）。
  const smIds = new Set(members.filter(m => m.isSpouseMember).map(m => m.id))
  const parentEdges = rels.filter(r => CHILD_TYPES.has(r.relationType))
  const edgesByChild = new Map()
  for (const r of parentEdges) {
    if (!edgesByChild.has(r.relatedId)) edgesByChild.set(r.relatedId, [])
    edgesByChild.get(r.relatedId).push(r)
  }
  for (const r of parentEdges) {
    if (smIds.has(r.memberId)) continue
    const other = (edgesByChild.get(r.relatedId) ?? []).find(e => e !== r)
    r.attrs = { ...(r.attrs ?? {}), otherParentId: other ? other.memberId : null }
  }
  // 移除外来配偶 -> 子女的关系记录
  let cleanedRels = rels.filter(r =>
    !(CHILD_TYPES.has(r.relationType) && smIds.has(r.memberId))
  )

  // 复杂婚姻示例固定放入一组共享配偶，便于在画布上看到同一个人出现在两家
  if (includeFolk) {
    injectSharedSpouseDemo({
      members,
      rels: cleanedRels,
      memberById,
      ancestorId,
      ancestorWifeId,
      ancestorBirth,
      surname,
      makeMember,
      makeSpouseName,
      addRel: (memberId, relatedId, relationType, attrs) => {
        cleanedRels.push({
          id: nextId(),
          memberId,
          relatedId,
          relationType,
          attrs: attrs ? { ...attrs } : {},
          createdAt: new Date().toISOString(),
        })
      },
    })
  }

  // 结合边补齐 orderBy，并清掉已废弃 attrs（与 bulkImport 归一化一致）
  cleanedRels = normalizeUnionData(cleanedRels).relationships

  // 无 attrs 的非结合边保持空对象，避免 undefined
  for (const r of cleanedRels) {
    if (!r.attrs) r.attrs = {}
  }

  // 头像用独立随机流，避免影响成员/关系拓扑的种子复现
  const avatarRng = createRng(((Number(seed) >>> 0) ^ 0xa5a5a5a5) || 1)
  const avatarStyle = AVATAR_STYLES[Math.floor(avatarRng() * AVATAR_STYLES.length)].id
  for (const m of members) {
    if (m.avatar) continue
    m.avatar = pickPresetAvatarSrc({
      gender: m.gender,
      birthDate: m.birthDate,
      style: avatarStyle,
      rng: avatarRng,
    })
  }

  return { members, rels: cleanedRels }
}

/**
 * 在始祖下放入「两位族人兄弟共用一位外来配偶」的示例结构。
 * 只在复杂婚姻示例中调用；经典 / 一夫一妻示例不注入，避免触发多段存续婚姻错误。
 */
function injectSharedSpouseDemo({
  rels,
  memberById,
  ancestorId,
  ancestorWifeId,
  ancestorBirth,
  surname,
  makeMember,
  makeSpouseName,
  addRel,
}) {
  const unionsOf = (id) =>
    rels.filter((r) => UNION_TYPES.has(r.relationType) && (r.memberId === id || r.relatedId === id))
  const childrenOf = (id) =>
    rels
      .filter((r) => CHILD_TYPES.has(r.relationType) && r.memberId === id)
      .map((r) => memberById.get(r.relatedId))
      .filter(Boolean)

  const sons = childrenOf(ancestorId).filter((m) => m.gender === Gender.MALE && !m.isSpouseMember)
  const parentFloor = [memberById.get(ancestorId)?.birthDate, memberById.get(ancestorWifeId)?.birthDate]
    .filter(Boolean)
    .sort()
    .at(-1)

  const ensureSon = (slot) => {
    if (sons[slot]) return sons[slot]
    const birthYear = ancestorBirth + 24 + slot * 3
    const id = makeMember(Gender.MALE, 1, birthYear, {
      customSurname: surname,
      notBefore: parentFloor,
    })
    addRel(ancestorId, id, RelationType.CHILD, { otherParentId: ancestorWifeId ?? null })
    const created = memberById.get(id)
    sons[slot] = created
    return created
  }

  let h1 = sons.find((s) => unionsOf(s.id).length > 0) ?? ensureSon(0)
  let h2 = sons.find((s) => s.id !== h1.id && unionsOf(s.id).length === 0)
  if (!h2) h2 = ensureSon(sons.length)

  let wifeId = unionsOf(h1.id).map((r) => (r.memberId === h1.id ? r.relatedId : r.memberId))[0]
  if (!wifeId) {
    const wifeBirth = Number(String(h1.birthDate ?? '').slice(0, 4)) || ancestorBirth + 24
    wifeId = makeMember(Gender.FEMALE, 1, wifeBirth, {
      customName: makeSpouseName(Gender.FEMALE, 1, surname),
      isSpouseMember: true,
    })
    addRel(h1.id, wifeId, RelationType.SPOUSE)
  }

  const wife = memberById.get(wifeId)
  if (wife) {
    wife.isSpouseMember = true
    wife.notes = '示例：共享配偶，同时与两位族人结合'
  }

  addRel(h2.id, wifeId, RelationType.SPOUSE)

  const h2Birth = Number(String(h2.birthDate ?? '').slice(0, 4)) || ancestorBirth + 27
  const childBirth = Math.min(h2Birth + 26, new Date().getFullYear())
  const childId = makeMember(Gender.MALE, 2, childBirth, {
    customSurname: surname,
    notBefore: [h2.birthDate, wife?.birthDate].filter(Boolean).sort().at(-1) || parentFloor,
  })
  addRel(h2.id, childId, RelationType.CHILD, { otherParentId: wifeId })
}

/** 按预设生成；folk 预设在不允许民间情形时自动关闭 includeFolk */
export function buildSampleFromPreset(presetId, { folkAllowed = true } = {}) {
  const preset = SAMPLE_PRESETS.find(p => p.id === presetId)
  if (!preset) throw new Error(`未知示例预设: ${presetId}`)

  const includeFolk = Boolean(preset.includeFolk && folkAllowed)
  return {
    preset,
    ...buildSampleData(preset.generations, preset.targetCount, {
      includeFolk,
      seed: preset.seed,
    }),
  }
}
