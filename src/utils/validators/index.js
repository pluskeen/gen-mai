import { createValidationContext } from "./context";
import { checkNameRules } from "./nameRules";
import { checkRelationRules } from "./relationRules";
import { checkCycleRules } from "./cycleRules";
import { checkDateRules } from "./dateRules";

/**
 * 族谱数据校验注册表。
 * 新增规则：写独立模块后挂到 RULES 即可。
 */
export const RULES = [
  {
    id: "name",
    run: (ctx, members) => checkNameRules(ctx, members),
  },
  {
    id: "relationship",
    run: (ctx, members, relationships) =>
      checkRelationRules(ctx, members, relationships),
  },
  {
    id: "cycle",
    run: (ctx, members, relationships) =>
      checkCycleRules(ctx, members, relationships),
  },
  {
    id: "date",
    run: (ctx, members, relationships) =>
      checkDateRules(ctx, members, relationships),
  },
];

/**
 * @param {{ marriagePolicy?: 'plural'|'monogamy' }} [options]
 * @returns {{ errors: object[], warnings: object[], issues: object[] }}
 */
export function validateFamilyData(members, relationships, options = {}) {
  const ctx = createValidationContext(members, options);
  for (const rule of RULES) {
    rule.run(ctx, members, relationships);
  }
  return {
    errors: ctx.errors,
    warnings: ctx.warnings,
    issues: [...ctx.errors, ...ctx.warnings],
  };
}
