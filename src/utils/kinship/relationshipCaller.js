import relationship from 'relationship.js'
import relationshipMode from 'relationship.js/mode'

relationship.setMode('guangdong', relationshipMode.guangdong.data)
relationship.setMode('north', relationshipMode.north.data)

/**
 * relationship.js 统一调用封装。
 * 保证 rawResults 是完整字符串数组，不截断，异常时返回空数组。
 *
 * relationship.js 的正确调用方式：relationship({ text, sex, mode? })
 * mode 仅在 'guangdong' / 'north' 时传入，'default' 时省略该字段。
 *
 * @param {string} text - 投喂的关系表达文本，如"爸爸的哥哥的儿子"
 * @param {0|1} sex - 基准人性别，男=1，女=0
 * @param {string} mode - 'default' | 'guangdong' | 'north'
 * @returns {string[]}
 */
export function callRelationship(text, sex, mode = 'default') {
  if (!text) return []
  try {
    const opts = { text, sex }
    if (mode && mode !== 'default') opts.mode = mode
    const result = relationship(opts)
    if (!result) return []
    if (Array.isArray(result)) return result.filter(Boolean)
    if (typeof result === 'string' && result.trim()) return [result.trim()]
    return []
  } catch {
    return []
  }
}
