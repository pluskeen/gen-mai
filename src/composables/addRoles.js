import { Gender, RelationType } from "../config/relationTypes";

/** 子女「另一方」选项：明确不详（如私生子、生母不明） */
export const UNKNOWN_PARENT = "__unknown__";
/** 子女「另一方」选项 / 添加父母：当场新建一位成员 */
export const NEW_PARENT = "__new__";

/** 表单里选的称谓：决定新成员的性别、是否领养、长幼；写库时换算为与性别无关的关系类型 */
export const AddRole = Object.freeze({
  FATHER: "father",
  MOTHER: "mother",
  SON: "son",
  DAUGHTER: "daughter",
  ADOPTED_SON: "adopted_son",
  ADOPTED_DAUGHTER: "adopted_daughter",
  ELDER_BROTHER: "elder_brother",
  YOUNGER_BROTHER: "younger_brother",
  ELDER_SISTER: "elder_sister",
  YOUNGER_SISTER: "younger_sister",
});

export const ROLE_LABEL = {
  [AddRole.FATHER]: "爸爸",
  [AddRole.MOTHER]: "妈妈",
  [AddRole.SON]: "儿子",
  [AddRole.DAUGHTER]: "女儿",
  [AddRole.ADOPTED_SON]: "养子",
  [AddRole.ADOPTED_DAUGHTER]: "养女",
  [AddRole.ELDER_BROTHER]: "哥哥",
  [AddRole.YOUNGER_BROTHER]: "弟弟",
  [AddRole.ELDER_SISTER]: "姐姐",
  [AddRole.YOUNGER_SISTER]: "妹妹",
};

const FEMALE_ROLES = new Set([
  AddRole.MOTHER,
  AddRole.DAUGHTER,
  AddRole.ADOPTED_DAUGHTER,
  AddRole.ELDER_SISTER,
  AddRole.YOUNGER_SISTER,
]);

export const genderOfRole = (role) => (FEMALE_ROLES.has(role) ? Gender.FEMALE : Gender.MALE);

export const childRelTypeOf = (role) =>
  role === AddRole.ADOPTED_SON || role === AddRole.ADOPTED_DAUGHTER
    ? RelationType.ADOPTED_CHILD
    : RelationType.CHILD;

export const isElderRole = (role) =>
  role === AddRole.ELDER_BROTHER || role === AddRole.ELDER_SISTER;

export const otherParentRoleOf = (role) =>
  role === AddRole.FATHER ? AddRole.MOTHER : AddRole.FATHER;
