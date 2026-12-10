/**
 * 从 relationship.js mode 引导自有粤语/北方推荐词库（仅编辑别名用，不进运行时查词）。
 * 产出：src/data/kinship-lexicon-guangdong.json、kinship-lexicon-north.json
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mode from 'relationship.js/mode'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.resolve(__dirname, '../src/data')

function overlayToLexicon(overlay) {
  const data = overlay?.data ?? {}
  const out = {}
  for (const [code, titles] of Object.entries(data)) {
    if (!code || !Array.isArray(titles) || !titles.length) continue
    out[code] = titles.slice(0, 3).filter(Boolean)
  }
  return out
}

function write(name, lexicon) {
  const file = path.join(outDir, name)
  fs.writeFileSync(file, `${JSON.stringify(lexicon)}\n`)
  console.log(`wrote ${file} (${Object.keys(lexicon).length} entries)`)
}

fs.mkdirSync(outDir, { recursive: true })
write('kinship-lexicon-guangdong.json', overlayToLexicon(mode.guangdong))
write('kinship-lexicon-north.json', overlayToLexicon(mode.north))
