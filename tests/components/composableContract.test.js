import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 组合式函数「解构契约」：解构出来的名字，必须真的在 return 对象里。
 *
 * 起因：ChangeStatusBar 解构 `localResolvedCount`，而 useChangeReview 的
 * return 里漏了它 —— 结果是 `undefined.value` 在渲染期直接抛错，整条状态条
 * 崩掉。单元测试覆盖不到（测试环境是 node，不挂组件），`vite build` 也发现
 * 不了（合法 JS），所以在这里做静态比对。
 *
 * 测试环境无 DOM、无 @vue/test-utils，因此解析源码：
 *   1. 从 `src/composables/*.js` 收集每个函数的 return 键
 *   2. 扫全 src 里的 `const { a, b: c } = useXxx(...)`，逐个比对
 *
 * return 对象可能嵌套（如 useCloudSync 的 `syncTree: async () => {...}`），
 * 因此不能靠正则截取，而是做括号配平 + 跳过字符串/注释，只在顶层取键。
 */

const SRC = new URL('../../src/', import.meta.url).pathname

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (name.endsWith('.js') || name.endsWith('.vue')) out.push(full)
  }
  return out
}

const files = walk(SRC)
const sources = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]))

/** 从 `{` 开始配平取出对象字面量的内文；跳过字符串、模板串与注释 */
function sliceObject(text, openIndex) {
  let depth = 0
  let i = openIndex
  while (i < text.length) {
    const ch = text[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch
      i += 1
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') i += 1
        i += 1
      }
      i += 1
      continue
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && text[i + 1] === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (ch === '{' || ch === '[' || ch === '(') depth += 1
    else if (ch === '}' || ch === ']' || ch === ')') {
      depth -= 1
      if (depth === 0) return { body: text.slice(openIndex + 1, i), end: i }
    }
    i += 1
  }
  return null
}

/** 按顶层逗号切分对象内文（跳过嵌套括号与注释） */
function topLevelParts(body) {
  const parts = []
  let current = ''
  let depth = 0
  let i = 0
  while (i < body.length) {
    const ch = body[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch
      current += ch
      i += 1
      while (i < body.length && body[i] !== quote) {
        if (body[i] === '\\') { current += body[i]; i += 1 }
        if (i < body.length) { current += body[i]; i += 1 }
      }
      current += quote
      i += 1
      continue
    }
    if (ch === '/' && body[i + 1] === '/') {
      while (i < body.length && body[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && body[i + 1] === '*') {
      i += 2
      while (i < body.length && !(body[i] === '*' && body[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (ch === '{' || ch === '[' || ch === '(') depth += 1
    else if (ch === '}' || ch === ']' || ch === ')') depth -= 1
    if (ch === ',' && depth === 0) {
      parts.push(current)
      current = ''
      i += 1
      continue
    }
    current += ch
    i += 1
  }
  parts.push(current)
  return parts
}

/** 收集组合式函数 return 出来的键（可能有多处 return，取并集） */
function collectReturns() {
  const out = new Map()
  for (const [file, text] of sources) {
    if (!file.includes('/composables/')) continue
    const keys = new Set()
    for (const m of text.matchAll(/\breturn\s*\{/g)) {
      const openIndex = m.index + m[0].length - 1
      const sliced = sliceObject(text, openIndex)
      if (!sliced) continue
      for (const raw of topLevelParts(sliced.body)) {
        const part = raw.trim()
        if (!part || part.startsWith('//') || part.startsWith('...')) continue
        const key = part.split(':')[0].trim()
        if (/^[A-Za-z_$][\w$]*$/.test(key)) keys.add(key)
      }
    }
    if (keys.size) out.set(file.split('/').pop().replace(/\.js$/, ''), keys)
  }
  return out
}

/** `const { a, b: c } = useXxx(` 形式的解构 */
function collectDestructures() {
  const out = []
  const pattern = /(?:const|let)\s*\{([^}]*)\}\s*=\s*(?:await\s+)?(\w+)\s*\(/g
  for (const [file, text] of sources) {
    for (const m of text.matchAll(pattern)) {
      const names = m[1]
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith('//'))
        .map((s) => s.split(':')[0].trim().replace(/^\.\.\./, ''))
        .filter(Boolean)
      const line = text.slice(0, m.index).split('\n').length
      out.push({ file: file.replace(SRC, 'src/'), line, callee: m[2], names })
    }
  }
  return out
}

const returns = collectReturns()

describe('组合式函数解构契约', () => {
  it('能识别出组合式函数的返回键（防止解析失配导致测试空转）', () => {
    expect(returns.size).toBeGreaterThan(3)
    // 抽查：这几个已知存在的键必须被识别到
    expect(returns.get('useChangeReview')?.has('localResolvedCount')).toBe(true)
    expect(returns.get('useCloudSync')?.has('syncTree')).toBe(true)
    expect(returns.get('useKinshipTitles')?.has('recompute')).toBe(true)
  })

  it('解构出来的名字都在 return 里', () => {
    const problems = []
    for (const { file, line, callee, names } of collectDestructures()) {
      const keys = returns.get(callee)
      if (!keys) continue // 不是本项目的组合式函数（computed / store 等）
      const missing = names.filter((n) => !keys.has(n))
      if (missing.length) problems.push(`${file}:${line} ${callee} 缺少 ${missing.join(', ')}`)
    }
    expect(problems, problems.join('\n')).toEqual([])
  })
})
