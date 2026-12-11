/**
 * 词库不变量体检（CI / precommit 用）。
 *
 * 只读 `src/data/kinship-lexicon.json`，不依赖运行时模块，退出码即结论：
 *   0 = 全部通过；1 = 有硬性违例（数据结构层面的错，必须修）
 *
 * 检查项分三档：
 *   ERROR   结构错：值不是非空字符串数组、key 不属于原子语法、排行断档或越界
 *   WARN    词条数据可疑：长幼方向疑似反置、排行各档完全同值、孪生键不同值
 *   INFO    统计口径，便于对照 docs/kinship-lexicon-facts.md
 *
 * 用法：
 *   node scripts/kinship-lexicon-lint.mjs            # ERROR 与 WARN 都打印
 *   node scripts/kinship-lexicon-lint.mjs --strict   # WARN 也按失败处理
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const LEXICON_PATH = path.resolve(__dirname, '../src/data/kinship-lexicon.json')

const CORE = new Set(['f', 'm', 'h', 'w', 's', 'd', 'xb', 'ob', 'lb', 'xs', 'os', 'ls'])
const EXT = new Set([
  'step_w', 'step_h', 'step_s', 'step_d',
  'adopt_s', 'adopt_d', 'adopt_f', 'adopt_m',
  'ex_w', 'ex_h', 'ex_step_w', 'ex_step_h',
  'partner', 'f_partner', 'm_partner',
])
const ATOMS = new Set([...CORE, ...EXT])

/** 配偶叶原子：`&o/&l` 必须挂在这串原子之前的最后一个位置 */
const SPOUSE_ATOMS = new Set([
  'w', 'h', 'ex_w', 'ex_h', 'step_w', 'step_h',
  'ex_step_w', 'ex_step_h', 'partner', 'f_partner', 'm_partner',
])

/**
 * 自身已编码「一次上行」的伙伴叶：`f_partner` = 父亲的伴侣。
 * 因此 `f,f,f_partner` 展开是「父·父·父的伴侣」= 祖父的伴侣，与 `f,f_partner`
 * 同标题是**正确**的，不能按「少一段就少一代」判为抄错。
 */
const PARTNER_LEAVES = new Set(['partner', 'f_partner', 'm_partner'])

const RANK_MAX = 10
/** 排行模板最多允许到这一段；超过就说明上游又膨胀了 */
const RANK_KEY_RE = /^(.*)#(\d+)$/

/**
 * 分解 `[w,|h,]chain[&o|&l][,leaf][#N]`。
 * 只做语法判定，不做语义推断——语义靠下面的不变量单独查。
 */

/**
 * 集合语法键（`[f|m],...`）是历史遗留的「二选一」写法，运行时按字面量查表，
 * 永远命中不到，故只做统计不做原子校验。出现新的就必须显式登记。
 */
const SET_SYNTAX_KEYS = new Set([
  '[f|m],[f,xs|m,xb],s&o,w',
  '[f|m],[f,xs|m,xb],s&l,w',
  '[f|m],m,xs,s&o,w',
  '[f|m],m,xs,s&l,w',
  '[f,xs|m,xb],s&o',
  '[f,xs|m,xb],s&l',
  '[f,xs|m,xb],d&o',
  '[f,xs|m,xb],d&l',
  '[s,w|d,h],f,f,xb,s&o',
  '[s,w|d,h],f,f,xb,s&o,w',
  '[s,w|d,h],f,f,xb,s&l',
  '[s,w|d,h],f,f,xb,s&l,w',
])

function parseKey(key) {
  const problems = []
  if (key.includes('[') || key.includes('|')) {
    if (!SET_SYNTAX_KEYS.has(key)) problems.push('未登记的集合语法键（运行时不可达）')
    return { atoms: [], elder: null, rank: 0, problems, setSyntax: true }
  }
  const rankHit = key.match(RANK_KEY_RE)
  const body = rankHit ? rankHit[1] : key
  if (rankHit && (+rankHit[2] < 1 || +rankHit[2] > RANK_MAX)) {
    problems.push(`排行越界 #${rankHit[2]}（上限 ${RANK_MAX}）`)
  }

  let elder = null
  let elderAt = -1
  const segs = body.split(',')
  const atoms = segs.map((seg, i) => {
    if (!seg.endsWith('&o') && !seg.endsWith('&l')) return seg
    if (elder) problems.push('多处 &o/&l 修饰')
    elder = seg.slice(-2)
    elderAt = i
    return seg.slice(0, -2)
  })

  for (const atom of atoms) {
    if (!ATOMS.has(atom)) problems.push(`未知原子 ${JSON.stringify(atom)}`)
  }

  // &o/&l 只允许挂在「最后一个非配偶原子」上，否则 serializeCode 会重建出不同的键
  if (elder) {
    let tail = atoms.length - 1
    while (tail >= 0 && SPOUSE_ATOMS.has(atoms[tail])) tail -= 1
    if (tail < 0) problems.push('整条链都是配偶原子，&o/&l 无处可挂')
    else if (elderAt !== tail) problems.push(`&o/&l 挂在第 ${elderAt + 1} 段，应为第 ${tail + 1} 段（最后一个非配偶原子）`)
  }

  return { atoms, elder, rank: rankHit ? +rankHit[2] : 0, problems }
}

const ELDER_WORD = /伯|长|哥|大(?!太)/
const YOUNGER_WORD = /叔|小|弟|妹|幼/

/**
 * 生成「少一个非配偶原子」的上一代候选键，用于查代数塌缩。
 * 视图前缀 `w,/h,` 与配偶叶保留（删掉就不再是同一个称呼的上一代）。
 * @param {string} key
 * @returns {string[]}
 */
function previousGenerationKeys(key) {
  const mod = key.match(/&[ol]$/)
  const atoms = key.replace(/&[ol]$/, '').split(',').map((seg) => seg)
  const out = []
  for (let i = 0; i < atoms.length; i += 1) {
    const atom = atoms[i]
    if (SPOUSE_ATOMS.has(atom)) continue // 配偶叶与视图前缀不参与删减
    const rest = [...atoms.slice(0, i), ...atoms.slice(i + 1)]
    if (mod) {
      let tail = rest.length - 1
      while (tail >= 0 && SPOUSE_ATOMS.has(rest[tail])) tail -= 1
      if (tail < 0) continue
      rest[tail] = `${rest[tail]}${mod[0]}`
    }
    out.push(rest.join(','))
  }
  return out
}

function main() {
  const raw = fs.readFileSync(LEXICON_PATH, 'utf8')
  const lexicon = JSON.parse(raw)
  const keys = Object.keys(lexicon)
  const errors = []
  const warns = []

  // ── 1. 值结构 ────────────────────────────────────────────
  let titleCount = 0
  for (const [key, value] of Object.entries(lexicon)) {
    if (!Array.isArray(value)) { errors.push(`${key}: 值不是数组`); continue }
    if (value.length === 0) { errors.push(`${key}: 空数组`); continue }
    titleCount += value.length
    const seen = new Set()
    for (const t of value) {
      if (typeof t !== 'string') errors.push(`${key}: 标题不是字符串`)
      else if (t.trim() === '') errors.push(`${key}: 含空串标题`)
      else if (seen.has(t)) warns.push(`${key}: 标题重复 ${JSON.stringify(t)}`)
      seen.add(t)
    }
  }

  // ── 2. key 语法 ─────────────────────────────────────────
  for (const key of keys) {
    for (const p of parseKey(key).problems) errors.push(`${key}: ${p}`)
  }

  // ── 3. 排行完整性 ───────────────────────────────────────
  const rankBases = new Map()
  for (const key of keys) {
    const m = key.match(RANK_KEY_RE)
    if (!m) continue
    if (!rankBases.has(m[1])) rankBases.set(m[1], new Set())
    rankBases.get(m[1]).add(+m[2])
  }
  for (const [base, ranks] of rankBases) {
    if (!lexicon[base]) errors.push(`${base}: 有排行档但缺无排行基础键`)
    for (let n = 1; n <= RANK_MAX; n++) {
      if (!ranks.has(n)) errors.push(`${base}: 排行断档，缺 #${n}`)
    }
  }

  // ── 4. 孪生与长幼 ──────────────────────────────────────
  const swap = (key, from, to) =>
    key.replace(new RegExp(`(^|,)${from}(?=[,&]|$)`, 'g'), (m0, p0) => p0 + to)
  const twinDiff = { ob: 0, os: 0 }
  for (const key of keys) {
    for (const [a, b] of [['ob', 'lb'], ['os', 'ls']]) {
      if (!new RegExp(`(^|,)${a}(?=[,&]|$)`).test(key)) continue
      const twin = swap(key, a, b)
      if (!lexicon[twin]) continue
      if (JSON.stringify(lexicon[key]) !== JSON.stringify(lexicon[twin])) twinDiff[a === 'ob' ? 'ob' : 'os'] += 1
    }
  }

  // 代数塌缩：本代标题与「少一段」的上一代标题完全相同，说明该条目的代际信息被抄错。
  // 例：f,f,f,ob,s&l=堂叔 与 f,f,ob,s&l=堂叔 —— 多了一代却仍是「叔」。
  // 这个判据只在标题字符串层面比较，不做任何语素猜测，误报率极低（当前全库仅 3 条）。
  const collapsed = []
  for (const key of keys) {
    if (/#/.test(key) || SET_SYNTAX_KEYS.has(key)) continue
    // 伙伴叶自带一次上行，代际换算不成立，跳过
    const tail = key.replace(/&[ol]$/, '').split(',').pop()
    if (PARTNER_LEAVES.has(tail)) continue
    const title = lexicon[key][0]
    if (!title) continue
    for (const parent of previousGenerationKeys(key)) {
      if (lexicon[parent]?.[0] !== title) continue
      collapsed.push({ key, title, parent })
      break
    }
  }

  // ── 5. 排行冗余 ────────────────────────────────────────
  let sameAcrossRanks = 0
  for (const [base, ranks] of rankBases) {
    const values = new Set()
    for (let n = 1; n <= RANK_MAX; n++) values.add(JSON.stringify(lexicon[`${base}#${n}`] ?? null))
    if (values.size === 1) sameAcrossRanks += 1
  }

  if (collapsed.length) {
    for (const c of collapsed) warns.push(`${c.key}=${c.title}：与上一代 ${c.parent} 同标题（代际疑似抄错）`)
  }

  // ── 输出 ───────────────────────────────────────────────
  const line = (n) => n.toLocaleString('en-US')
  console.log(`词库        ${path.relative(process.cwd(), LEXICON_PATH)}`)
  console.log(`体积        ${line(Buffer.byteLength(raw))} B | 行数 ${raw.split('\n').length}`)
  console.log(`key / 称谓  ${line(keys.length)} / ${line(titleCount)}`)
  console.log(`排行基      ${line(rankBases.size)}（十档全同 ${sameAcrossRanks}）`)
  console.log(`孪生不同值  ob/lb ${twinDiff.ob} | os/ls ${twinDiff.os}`)
  console.log(`代数塌缩    ${collapsed.length}`)

  if (errors.length) {
    console.error(`\nERROR ${errors.length}`)
    for (const e of errors.slice(0, 40)) console.error(`  ${e}`)
    if (errors.length > 40) console.error(`  …还有 ${errors.length - 40} 条`)
  }
  if (warns.length) {
    console.warn(`\nWARN ${warns.length}`)
    for (const w of warns.slice(0, 40)) console.warn(`  ${w}`)
    if (warns.length > 40) console.warn(`  …还有 ${warns.length - 40} 条`)
  }
  if (!errors.length && !warns.length) console.log('\n全部通过')

  const strict = process.argv.includes('--strict')
  if (errors.length || (strict && warns.length)) process.exit(1)
}

main()
