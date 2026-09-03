/**
 * 关系/成员的中文展示文案拼装
 * 与 store 状态无关的纯函数：调用方传入 memberMap 即可，方便脱离 Pinia 单独测试
 */
import { RELATION_TYPE_LABEL } from '../config/relationTypes'

/** 关系类型 -> 中文标签；未收录的类型原样返回，避免界面显示空白 */
export function relationTypeLabel(type) {
  return RELATION_TYPE_LABEL[type] || type
}

/** 成员 id -> 展示名；成员已被删除或不存在时返回 #id 占位，避免拼接出 undefined */
export function memberName(memberMap, id) {
  return memberMap.get(id)?.name || `#${id}`
}

/** 拼装"【目标】是【本人】的【关系】"这样的描述句，供操作记录、删除确认等场景使用 */
export function relationSentence(memberMap, rel) {
  if (!rel) return '关系信息缺失'
  const selfName = memberName(memberMap, rel.memberId)
  const targetName = memberName(memberMap, rel.relatedId)
  return `【${targetName}】是【${selfName}】的【${relationTypeLabel(rel.relationType)}】`
}
