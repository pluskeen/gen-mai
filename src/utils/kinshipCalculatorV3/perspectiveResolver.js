/**
 * 基准视角解析模块
 * 判断基准人是否为"配偶视角"——即该成员本身不是家谱血缘主线成员，
 * 只是某家谱成员的配偶（存续婚姻）。
 *
 * 配偶视角的业务含义：
 *  - 不展示"添加父母"/"添加子女"快速入口
 *  - 对基准人父母留空
 *  - 兄弟姐妹转换为"老婆/老公的哥哥"等表达
 */

/**
 * 判断 baseId 是否为纯配偶视角。
 * 读取 member.isSpouseMember 字段（由创建流程显式标记）。
 *
 * @param {string|number} baseId
 * @param {Map<id, object>} memberById
 * @returns {boolean}
 */
export function isSpousePerspective(baseId, memberById) {
  const member = memberById?.get(baseId)
  return member?.isSpouseMember === true
}
