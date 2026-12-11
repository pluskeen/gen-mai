/**
 * 词库格式化：把 `src/data/kinship-lexicon.json` 排成「一键一行」的可 review 形态。
 *
 * 这不是生成器——不合成任何称谓，只做三类无损整理：
 *   1. 去掉值里的空串元素（`""` 是上游排行展开的产物，`hasDisplayableTitle` 本就不认）
 *   2. 去掉值内的重复标题（保留首次出现的顺序，`[0]` 语义不变）
 *   3. 整条值清空后删除该 key（否则会变成 `[]` 脏数据）
 *
 * key 顺序原样保留：当前 BFS 顺序的 brotli 体积比字典序小 5.2%，排序会让产物变大。
 *
 * 用法：
 *   node scripts/kinship-lexicon-format.mjs           # 就地重写
 *   node scripts/kinship-lexicon-format.mjs --check   # 只检查，未格式化则退出码 1
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const LEXICON_PATH = path.resolve(__dirname, '../src/data/kinship-lexicon.json')

/**
 * @param {Record<string, unknown>} lexicon
 * @returns {{ lexicon: Record<string, string[]>, dropped: { emptyTitles: number, dedupedKeys: number, emptiedKeys: number } }}
 */
export function normalizeLexicon(lexicon) {
  const out = {}
  const dropped = { emptyTitles: 0, dedupedKeys: 0, emptiedKeys: 0 }

  for (const [key, value] of Object.entries(lexicon)) {
    if (!Array.isArray(value)) {
      dropped.emptiedKeys += 1
      continue
    }
    const kept = []
    let hadDuplicate = false
    for (const title of value) {
      if (typeof title !== 'string' || title.trim() === '') {
        dropped.emptyTitles += 1
        continue
      }
      if (kept.includes(title)) {
        hadDuplicate = true
        continue
      }
      kept.push(title)
    }
    if (hadDuplicate) dropped.dedupedKeys += 1
    if (kept.length === 0) {
      dropped.emptiedKeys += 1
      continue
    }
    out[key] = kept
  }

  return { lexicon: out, dropped }
}

/** 一键一行；末尾留换行，避免编辑器追加/删除最后一行的噪声 diff。 */
export function serializeLexicon(lexicon) {
  const keys = Object.keys(lexicon)
  if (!keys.length) return '{}\n'
  const body = keys.map((key) => `  ${JSON.stringify(key)}: ${JSON.stringify(lexicon[key])}`).join(',\n')
  return `{\n${body}\n}\n`
}

/** 只计算目标形态，不落盘。 */
export function planFormat(file = LEXICON_PATH) {
  const raw = fs.readFileSync(file, 'utf8')
  const { lexicon, dropped } = normalizeLexicon(JSON.parse(raw))
  const next = serializeLexicon(lexicon)
  return { raw, next, changed: next !== raw, keys: Object.keys(lexicon).length, dropped }
}

export function formatFile(file = LEXICON_PATH) {
  const plan = planFormat(file)
  if (plan.changed) fs.writeFileSync(file, plan.next)
  return plan
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { changed, keys, dropped } = planFormat()

  if (process.argv.includes('--check')) {
    if (changed) {
      console.error('词库未格式化：请运行 npm run kinship:format')
      process.exit(1)
    }
    console.log(`词库格式 OK（keys ${keys}）`)
  } else {
    formatFile()
    console.log(
      changed
        ? `已重写 kinship-lexicon.json\n  keys ${keys} | 删空串 ${dropped.emptyTitles} | 去重 ${dropped.dedupedKeys} 键 | 整条清空 ${dropped.emptiedKeys} 键`
        : `已是目标形态（keys ${keys}）`,
    )
  }
}
