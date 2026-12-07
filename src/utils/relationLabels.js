/**
 * 关系/成员的中文展示文案拼装
 * 与 store 状态无关的纯函数：调用方传入 memberMap 即可，方便脱离 Pinia 单独测试
 */
import { Gender, RELATION_TYPE_LABEL, RelationType } from '../config/relationTypes'
import { attrsOf } from '../domain/unionAttrs'

/** 关系类型 -> 中文标签；未收录的类型原样返回，避免界面显示空白 */
export function relationTypeLabel(type) {
  return RELATION_TYPE_LABEL[type] || type
}

/** 成员 id -> 展示名；成员已被删除或不存在时返回 #id 占位，避免拼接出 undefined */
export function memberName(memberMap, id) {
  return memberMap.get(id)?.name || `#${id}`
}

/** 关系另一端相对 selfId 是什么（按对方性别取词），如「儿子」「妈妈」「姐姐」「前配偶」 */
export function relationRoleText(rel, selfId, memberMap) {
  const otherId = rel.memberId === selfId ? rel.relatedId : rel.memberId
  const female = memberMap.get(otherId)?.gender === Gender.FEMALE
  const selfIsParent = rel.memberId === selfId
  switch (rel.relationType) {
    case RelationType.CHILD:
      return selfIsParent ? (female ? '女儿' : '儿子') : (female ? '妈妈' : '爸爸')
    case RelationType.ADOPTED_CHILD:
      return selfIsParent ? (female ? '养女' : '养子') : (female ? '养母' : '养父')
    case RelationType.SIBLING: {
      const elderId = attrsOf(rel).elderId
      if (elderId === otherId) return female ? '姐姐' : '哥哥'
      if (elderId === selfId) return female ? '妹妹' : '弟弟'
      return female ? '姐妹' : '兄弟'
    }
    default:
      return relationTypeLabel(rel.relationType)
  }
}

/** 拼装"【目标】是【本人】的【关系】"这样的描述句，供操作记录、删除确认等场景使用 */
export function relationSentence(memberMap, rel) {
  if (!rel) return '关系信息缺失'
  const selfName = memberName(memberMap, rel.memberId)
  const targetName = memberName(memberMap, rel.relatedId)
  return `【${targetName}】是【${selfName}】的【${relationRoleText(rel, rel.memberId, memberMap)}】`
}
