/**
 * 成员性别变更时，同步修正与其相关的"性别成对"关系类型
 * 与 store 状态无关的纯函数，方便脱离 Pinia 单独测试
 */
import { Gender, RelationType } from '../config/relationTypes'

/**
 * 根据目标成员的新性别，把关系类型换成对应性别的一侧
 * 例如某成员改为女性后，原本指向她的 father 关系应改写为 mother
 * 与性别无关的类型（配偶、领养以外的兄弟姐妹关系已在下方覆盖）原样返回
 */
export function coerceRelationTypeByGender(relationType, gender) {
  if (gender !== Gender.MALE && gender !== Gender.FEMALE) return relationType

  if (relationType === RelationType.FATHER || relationType === RelationType.MOTHER) {
    return gender === Gender.FEMALE ? RelationType.MOTHER : RelationType.FATHER
  }
  if (relationType === RelationType.SON || relationType === RelationType.DAUGHTER) {
    return gender === Gender.FEMALE ? RelationType.DAUGHTER : RelationType.SON
  }
  if (relationType === RelationType.ADOPTED_SON || relationType === RelationType.ADOPTED_DAUGHTER) {
    return gender === Gender.FEMALE ? RelationType.ADOPTED_DAUGHTER : RelationType.ADOPTED_SON
  }
  if (relationType === RelationType.ELDER_BROTHER || relationType === RelationType.ELDER_SISTER) {
    return gender === Gender.FEMALE ? RelationType.ELDER_SISTER : RelationType.ELDER_BROTHER
  }
  if (relationType === RelationType.YOUNGER_BROTHER || relationType === RelationType.YOUNGER_SISTER) {
    return gender === Gender.FEMALE ? RelationType.YOUNGER_SISTER : RelationType.YOUNGER_BROTHER
  }

  return relationType
}
