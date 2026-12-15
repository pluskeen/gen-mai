import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * 组件事件契约：父组件监听了什么，子组件就必须声明什么。
 *
 * 起因：`<ChangeStatusBar @reviewed="...">` 而 ChangeStatusBar 没写 defineEmits，
 * Vue 抛 "Extraneous non-emits event listeners" —— 且那条事件从未真正转发出去，
 * 接受变更后 Home 的结构校验一直没刷新。
 *
 * 测试环境是 node（无 DOM、无 @vue/test-utils），所以直接解析 SFC 源码做静态对比。
 * 只覆盖本项目实际用到的写法：<Xxx @event="...">、defineEmits([...])。
 */

const SRC = new URL('../../src/', import.meta.url).pathname

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (name.endsWith('.vue')) out.push(full)
  }
  return out
}

const vueFiles = walk(SRC)

function read(file) {
  return readFileSync(file, 'utf8')
}

/** 文件名 → 文件路径（全局唯一才可用；本项目组件名不重复） */
const componentByName = new Map()
for (const file of vueFiles) {
  const base = file.split('/').pop().replace(/\.vue$/, '')
  componentByName.set(base, file)
}

/** 解析 defineEmits 声明的事件名 */
function declaredEmits(source) {
  const m = source.match(/defineEmits\s*(?:<[^>]*>)?\s*\(\s*\[([\s\S]*?)\]/)
  if (!m) return new Set()
  const names = new Set()
  for (const hit of m[1].matchAll(/['"`]([^'"`]+)['"`]/g)) names.add(normalize(hit[1]))
  return names
}

/**
 * 模板里的 kebab-case 与 emits 里的 camelCase 是同一个事件：
 * `update:lunar-text` ↔ `update:lunarText`。比较前统一成小写去连字符。
 */
function normalize(event) {
  return event.replace(/-/g, '').toLowerCase()
}

/** 是否把 attributes 透传给根节点（inheritAttrs: false 会阻止自动继承） */
function blocksAttrInheritance(source) {
  return /inheritAttrs\s*:\s*false/.test(source)
}

/**
 * 找出模板里所有「子组件标签 + 它身上的 @event」。
 * 只认本项目存在的组件名，避免把原生标签（@click 等）算进来。
 */
function listenPairs(source) {
  const template = source.slice(0, source.indexOf('</template>') + '</template>'.length)
  const pairs = []
  for (const [name] of componentByName) {
    const tagRe = new RegExp(`<${name}\\b[\\s\\S]*?(?=/>|>[\\s\\S]*?</${name}>)`, 'g')
    for (const block of template.matchAll(tagRe)) {
      const events = [...block[0].matchAll(/@([a-zA-Z][\w-]*)\s*=/g)].map(m => m[1])
      const vModels = [...block[0].matchAll(/v-model:([\w-]+)\s*=/g)].map(m => `update:${m[1]}`)
      for (const ev of [...events, ...vModels]) pairs.push({ name, event: ev })
    }
  }
  return pairs
}

describe('组件事件契约', () => {
  it('能找到组件目录（防止路径写错导致用例空跑）', () => {
    expect(vueFiles.length).toBeGreaterThan(50)
    expect(componentByName.has('ChangeStatusBar')).toBe(true)
  })

  it('父组件监听的每个事件，子组件都声明了 emits', () => {
    const problems = []

    for (const file of vueFiles) {
      for (const { name, event } of listenPairs(read(file))) {
        const childFile = componentByName.get(name)
        if (!childFile) continue
        const childSource = read(childFile)
        const emits = declaredEmits(childSource)
        const key = normalize(event)

        if (emits.has(key)) continue

        // 未声明 emits 但显式关掉属性继承：监听会彻底丢失，必须报
        if (blocksAttrInheritance(childSource)) {
          problems.push(
            `${name} 未声明 emits 且 inheritAttrs:false，${event} 会被丢弃（被 ${relative(SRC, file)} 使用）`,
          )
          continue
        }

        problems.push(
          `${name} 未声明 ${event}（被 ${relative(SRC, file)} 使用；Vue 会告警且无法保证转发）`,
        )
      }
    }

    expect(problems).toEqual([])
  })
})
