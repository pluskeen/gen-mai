/**
 * 称谓词库覆盖率体检（评审用一次性脚本，非生产代码）。
 *
 * 用途：按 pathFinder 的真实边界枚举「可达 relationCode」，用三路取词
 * （直查 → 兄弟位折叠规范化 → 文本查询兜底）统计自有词库能覆盖多少，
 * 并把缺口按 code 段数分组打印。评审文档 docs/kinship-title-design-review.md
 * 中的全部数字均由本脚本产出。
 *
 * 用法：
 *   node scripts/kinship-coverage.mjs              # 覆盖率 + 缺口
 *   node scripts/kinship-coverage.mjs --measure-size   # 额外测量产物体积
 *
 * 依赖 relationship.js 仅作为 oracle；实施阶段应迁到 devDependencies，
 * 并把本脚本的枚举逻辑并入 build-kinship-lexicon.mjs。
 */

import zlib from 'node:zlib'
import relationship from 'relationship.js'

const ORACLE = relationship
const DATA = relationship.data

// 与 src/utils/kinship/pathFinder.js 的 ANCESTOR_DEPTH 保持一致
const DEPTH = { paternal: 5, mixed: 4 }
const SIDE_DOWN = 3 // 旁系向下展开层数
const LINE_DOWN = 5 // 直系后代枚举层数

// 性别推断：长子/长女按父系默认，这里只决定配偶叶用 w 还是 h
const MALE_ATOMS = new Set(['f', 'ob', 'lb', 'xb', 's'])

// 兄弟/姐妹原子 → 用于文本查询的中文标签
const LABEL = {
  f: '爸爸', m: '妈妈', s: '儿子', d: '女儿',
  ob: '哥哥', lb: '弟弟', os: '姐姐', ls: '妹妹',
  xb: '兄弟', xs: '姐妹', w: '老婆', h: '老公',
}

/**
 * 规范化：词库把「中段的兄弟姐妹」折叠成 xb/xs，末段才保留 ob/lb/os/ls。
 * 例：f,ob,s → f,xb,s ；f,f,os → f,f,xs ；f,ob → f,ob（末段不动）
 */
function normalize(code) {
  const parts = code.split(',')
  return parts
    .map((atom, i) => {
      if (i === parts.length - 1) return atom
      if (atom === 'ob' || atom === 'lb') return 'xb'
      if (atom === 'os' || atom === 'ls') return 'xs'
      return atom
    })
    .join(',')
}

const toText = (code) => code.split(',').map((a) => LABEL[a]).join('的')

// ── 枚举可达 code ────────────────────────────────────────────

function enumerateReachableCodes() {
  const codes = new Set()

  // 向上：纯父系 ≤paternal，含母系跳转 ≤mixed
  const ancestors = []
  const walkUp = (path, up, maternalHops) => {
    if (up > 0) {
      if (up > (maternalHops > 0 ? DEPTH.mixed : DEPTH.paternal)) return
      codes.add(path)
      ancestors.push(path)
    }
    if (up >= DEPTH.paternal) return
    walkUp(path ? `${path},f` : 'f', up + 1, maternalHops)
    walkUp(path ? `${path},m` : 'm', up + 1, maternalHops + 1)
  }
  walkUp('', 0, 0)

  // 向下展开
  const walkDown = (path, remain) => {
    if (remain <= 0) return
    for (const atom of ['s', 'd']) {
      const next = path ? `${path},${atom}` : atom
      codes.add(next)
      walkDown(next, remain - 1)
    }
  }

  // 旁系：祖先 + 一层兄弟姐妹 + 向下
  for (const ancestor of ancestors) {
    for (const sib of ['ob', 'lb', 'os', 'ls', 'xb', 'xs']) {
      const base = `${ancestor},${sib}`
      codes.add(base)
      walkDown(base, SIDE_DOWN)
    }
  }
  // 直系后代
  walkDown('', LINE_DOWN)

  // 配偶叶（性别感知，不叠加配偶）
  for (const code of [...codes]) {
    const last = code.split(',').pop()
    if (last === 'w' || last === 'h') continue
    codes.add(`${code},${MALE_ATOMS.has(last) ? 'w' : 'h'}`)
  }

  return codes
}

// ── 三路取词 ────────────────────────────────────────────────

const lookup = {
  direct: (code) => DATA.get(code) ?? null,
  normalized: (code) => {
    const n = normalize(code)
    return n === code ? null : (DATA.get(n) ?? null)
  },
  text: (code) => {
    try {
      const titles = ORACLE({ text: toText(code), sex: 1 })
      return Array.isArray(titles) && titles.length > 0 ? titles : null
    } catch {
      return null
    }
  },
}

function resolve(code) {
  const direct = lookup.direct(code)
  if (direct) return { via: 'direct', titles: direct }
  const normalized = lookup.normalized(code)
  if (normalized) return { via: 'normalized', titles: normalized }
  const text = lookup.text(code)
  if (text) return { via: 'text', titles: text }
  return { via: 'missing', titles: null }
}

// ── 主流程 ──────────────────────────────────────────────────

const codes = enumerateReachableCodes()
const stats = { direct: 0, normalized: 0, text: 0, missing: 0 }
const missingByDepth = new Map()
const spaceByDepth = new Map()
const hitByDepth = new Map()
const lexicon = {}

for (const code of codes) {
  const { via, titles } = resolve(code)
  stats[via] += 1

  const depth = code.split(',').length
  spaceByDepth.set(depth, (spaceByDepth.get(depth) ?? 0) + 1)

  if (via === 'missing') {
    if (!missingByDepth.has(depth)) missingByDepth.set(depth, [])
    missingByDepth.get(depth).push(code)
    continue
  }
  hitByDepth.set(depth, (hitByDepth.get(depth) ?? 0) + 1)
  lexicon[code] = titles
}

const hit = codes.size - stats.missing
const pct = ((hit / codes.size) * 100).toFixed(1)

console.log(`可达 code 空间      ${codes.size}`)
console.log(`直查命中            ${stats.direct}（${pctOf(stats.direct, codes.size)}）`)
console.log(`折叠规范化后命中    ${stats.normalized}（${pctOf(stats.normalized, codes.size)}）`)
console.log(`文本查询兜底        ${stats.text}（${pctOf(stats.text, codes.size)}）`)
console.log(`并集覆盖            ${hit}（${pct}%）`)
console.log(`三路皆空            ${stats.missing}（${pctOf(stats.missing, codes.size)}）`)
console.log('')
console.log('缺口按 code 段数：')
for (const depth of [...missingByDepth.keys()].sort((a, b) => a - b)) {
  const list = missingByDepth.get(depth)
  const allLineal = list.every((c) => /^[sd](,[sd])*(,[wh])?$/.test(c))
  console.log(
    `  ${depth} 段  ${String(list.length).padStart(4)} 条${allLineal ? '  （全部为直系后代）' : ''}`,
  )
}

console.log('')
console.log('各段空间与覆盖率：')
for (const depth of [...spaceByDepth.keys()].sort((a, b) => a - b)) {
  const space = spaceByDepth.get(depth)
  const hitDepth = hitByDepth.get(depth) ?? 0
  console.log(
    `  ${String(depth).padStart(2)} 段  空间 ${String(space).padStart(5)}  覆盖 ${String(hitDepth).padStart(5)}  ${pctOf(hitDepth, space)}`,
  )
}

if (process.argv.includes('--measure-size')) {
  const first = Object.fromEntries(
    Object.entries(lexicon).map(([k, v]) => [k, v[0]]),
  )
  const top3 = Object.entries(lexicon)
    .map(([k, v]) => `${k}=${v.slice(0, 3).join('/')}`)
    .join('\n')
  console.log('')
  console.log(`词库条目            ${Object.keys(lexicon).length}`)
  console.log(`仅首标题 gzip       ${zlib.gzipSync(JSON.stringify(first)).length} B`)
  console.log(`前 3 标题 gzip      ${zlib.gzipSync(top3).length} B（行式）`)
  const multi = Object.values(lexicon).filter((v) => v.length > 1).length
  console.log(`多候选条目          ${multi}`)
}

function pctOf(n, total) {
  return `${((n / total) * 100).toFixed(1)}%`
}
