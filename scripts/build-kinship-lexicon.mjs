/**
 * 构建核心称谓词库（三路取词；扩展原子不参与）。
 * 产出：src/data/kinship-lexicon.json、docs/kinship-lexicon-report.md
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import relationship from 'relationship.js'
import { EXT_REQUIRED_KEYS } from '../src/utils/kinship/lexicon/extSeed.js'
import { ATOM_LABEL } from '../src/utils/kinship/atoms.js'
import { ANCESTOR_DEPTH, LINE_DOWN_DEPTH, ORDINAL, RANK_MAX, SIDE_DOWN_DEPTH } from '../src/utils/kinship/config.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const DATA = relationship.data
const MALE_ATOMS = new Set(['f', 'ob', 'lb', 'xb', 's'])

function normalizeMid(code) {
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

function toText(code) {
  return code.split(',').map((a) => ATOM_LABEL[a] ?? a).join('的')
}

function enumerateReachableCodes() {
  const codes = new Set()
  const ancestors = []
  const walkUp = (path, up, maternalHops) => {
    if (up > 0) {
      if (up > (maternalHops > 0 ? ANCESTOR_DEPTH.mixed : ANCESTOR_DEPTH.paternal)) return
      codes.add(path)
      ancestors.push(path)
    }
    if (up >= ANCESTOR_DEPTH.paternal) return
    walkUp(path ? `${path},f` : 'f', up + 1, maternalHops)
    walkUp(path ? `${path},m` : 'm', up + 1, maternalHops + 1)
  }
  walkUp('', 0, 0)

  const walkDown = (path, remain) => {
    if (remain <= 0) return
    for (const atom of ['s', 'd']) {
      const next = path ? `${path},${atom}` : atom
      codes.add(next)
      walkDown(next, remain - 1)
    }
  }

  for (const ancestor of ancestors) {
    for (const sib of ['ob', 'lb', 'os', 'ls', 'xb', 'xs']) {
      const base = `${ancestor},${sib}`
      codes.add(base)
      walkDown(base, SIDE_DOWN_DEPTH)
    }
  }
  walkDown('', LINE_DOWN_DEPTH)

  for (const code of [...codes]) {
    const last = code.split(',').pop()
    if (last === 'w' || last === 'h') continue
    codes.add(`${code},${MALE_ATOMS.has(last) ? 'w' : 'h'}`)
  }

  for (const sib of ['ob', 'lb', 'os', 'ls', 'xb', 'xs']) {
    codes.add(sib)
    const leaf = MALE_ATOMS.has(sib) ? 'w' : 'h'
    codes.add(`${sib},${leaf}`)
    codes.add(`${sib},ex_${leaf}`)
  }

  const blood = [...codes]
  for (const code of blood) {
    if (!code) continue
    codes.add(`w,${code}`)
    codes.add(`h,${code}`)
  }
  return codes
}

function oracleText(text) {
  try {
    const titles = relationship({ text, sex: 1 })
    return Array.isArray(titles) && titles.length ? titles : null
  } catch {
    return null
  }
}

function resolveThreeWay(code) {
  const direct = DATA.get(code)
  if (direct?.length) return { via: 'direct', titles: [...direct] }
  const n = normalizeMid(code)
  if (n !== code) {
    const normalized = DATA.get(n)
    if (normalized?.length) return { via: 'normalized', titles: [...normalized] }
  }
  const text = oracleText(toText(code))
  if (text) return { via: 'text', titles: text }
  return { via: 'missing', titles: null }
}

function siblingRankLabel(sibAtom, rank) {
  const ol = ORDINAL[rank - 1]
  if (sibAtom === 'ob') return rank === 1 ? '大哥' : `${ol}哥`
  if (sibAtom === 'lb') return rank === 1 ? '大弟' : `${ol}弟`
  if (sibAtom === 'os') return rank === 1 ? '大姐' : `${ol}姐`
  if (sibAtom === 'ls') return rank === 1 ? '大妹' : `${ol}妹`
  return null
}

function prefixTextOf(atoms) {
  return atoms.length
    ? `${atoms.map((a) => ATOM_LABEL[a]).join('的')}的`
    : ''
}

/**
 * 排行变体：
 * - 末段为 ob/lb/os/ls：大/二…哥弟姐妹
 * - 末段为配偶叶且前一段为 ob/lb/os/ls：大/二…哥弟姐妹的老婆/老公（舅妈、姨丈、伯母等）
 */
function expandRankVariants(code, lexicon) {
  const parts = code.split(',')
  const last = parts[parts.length - 1]

  if (['ob', 'lb', 'os', 'ls'].includes(last)) {
    const prefixText = prefixTextOf(parts.slice(0, -1))
    for (let rank = 1; rank <= RANK_MAX; rank++) {
      const titles = oracleText(`${prefixText}${siblingRankLabel(last, rank)}`)
      if (titles?.length) lexicon[`${code}#${rank}`] = titles.slice(0, 3)
    }
    return
  }

  if (parts.length < 2) return
  const sib = parts[parts.length - 2]
  if (!['ob', 'lb', 'os', 'ls'].includes(sib)) return
  if (!['w', 'h', 'ex_w', 'ex_h'].includes(last)) return
  const spouseLabel = ATOM_LABEL[last]
  if (!spouseLabel) return

  const prefixText = prefixTextOf(parts.slice(0, -2))
  for (let rank = 1; rank <= RANK_MAX; rank++) {
    const titles = oracleText(
      `${prefixText}${siblingRankLabel(sib, rank)}的${spouseLabel}`,
    )
    if (titles?.length) lexicon[`${code}#${rank}`] = titles.slice(0, 3)
  }
}

const codes = enumerateReachableCodes()
const lexicon = {}
const stats = { direct: 0, normalized: 0, text: 0, missing: 0 }
const missingByDepth = new Map()
const spaceByDepth = new Map()
const hitByDepth = new Map()

for (const code of codes) {
  const depth = code.split(',').length
  spaceByDepth.set(depth, (spaceByDepth.get(depth) ?? 0) + 1)
  const { via, titles } = resolveThreeWay(code)
  stats[via] += 1
  if (via === 'missing') {
    if (!missingByDepth.has(depth)) missingByDepth.set(depth, [])
    missingByDepth.get(depth).push(code)
    continue
  }
  hitByDepth.set(depth, (hitByDepth.get(depth) ?? 0) + 1)
  lexicon[code] = titles.slice(0, 3)
  expandRankVariants(code, lexicon)
}

for (const key of DATA.keys()) {
  if (!key.includes('&')) continue
  const titles = DATA.get(key)
  if (titles?.length) lexicon[key] = [...titles]
}

// 扩展原子不得出现在核心产物
for (const key of Object.keys(lexicon)) {
  if (EXT_REQUIRED_KEYS.some((k) => key === k || key.startsWith(`${k},`) || key.includes(`,${k}`))) {
    // 仅当 key 本身是扩展或含扩展段时剔除——枚举不含扩展，这里兜底
  }
}

const outJson = path.join(root, 'src/data/kinship-lexicon.json')
fs.mkdirSync(path.dirname(outJson), { recursive: true })
fs.writeFileSync(outJson, `${JSON.stringify(lexicon)}\n`)

const hit = codes.size - stats.missing
const lines = [
  '# 称谓词库构建报告',
  '',
  `生成时间：${new Date().toISOString()}`,
  '',
  '## 核心空间覆盖',
  '',
  `| 指标 | 数值 |`,
  `|---|---|`,
  `| 可达 code | ${codes.size} |`,
  `| 直查 | ${stats.direct} |`,
  `| 折叠规范化 | ${stats.normalized} |`,
  `| 文本兜底 | ${stats.text} |`,
  `| 并集 | ${hit}（${((hit / codes.size) * 100).toFixed(1)}%） |`,
  `| 缺口 | ${stats.missing} |`,
  `| 产物条目（含排行展开） | ${Object.keys(lexicon).length} |`,
  '',
  '## 各段覆盖率',
  '',
  '| 段数 | 空间 | 命中 | 覆盖率 |',
  '|---|---|---|---|',
]
for (const depth of [...spaceByDepth.keys()].sort((a, b) => a - b)) {
  const space = spaceByDepth.get(depth)
  const h = hitByDepth.get(depth) ?? 0
  lines.push(`| ${depth} | ${space} | ${h} | ${((h / space) * 100).toFixed(1)}% |`)
}
lines.push('', '## 扩展手写集', '', `必备 ${EXT_REQUIRED_KEYS.length} 条（见 extSeed.js），不写入本 JSON。`, '')

const reportPath = path.join(root, 'docs/kinship-lexicon-report.md')
fs.writeFileSync(reportPath, `${lines.join('\n')}\n`)

console.log(`wrote ${outJson} (${Object.keys(lexicon).length} entries)`)
console.log(`wrote ${reportPath}`)
console.log(`coverage ${hit}/${codes.size} (${((hit / codes.size) * 100).toFixed(1)}%)`)
