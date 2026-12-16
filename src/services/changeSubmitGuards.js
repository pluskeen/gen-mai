/**
 * changeSubmitGuards.js
 * 提交前的校验插槽（guard，守卫）。
 *
 * 设计目标：把「提交前要做什么校验」从提交流程里剥出来。
 * 以后加校验 = 写一个 guard 函数 + 注册进数组，不必碰 useChangeSubmit。
 *
 * ── 为什么是「插槽 + 插件」而不是直接写死校验 ──────────────────
 * 提交前校验有个天然约束：此刻只能看到「本机 + 基线 + 待提交条目」，
 * 看不到云端正式树、也看不到别人正在排队审合的包。
 * 所以这里适合放「纯数据规则」（日期不合法、姓名重复、关系成环……），
 * 不适合放「需要全局状态」的判定 —— 那类会误伤正常的连续提交
 * （后端 checkDependencies 已经踩过这个坑，见其注释）。
 *
 * ── guard 的契约 ────────────────────────────────────────────────
 * 每个 guard 是一个纯函数：
 *
 *   (context) => issue[] | issue | null | undefined
 *
 *   context = {
 *     treeId:        string | number,
 *     items:         object[],   待提交的条目（changeDiff 产出，全量差集）
 *     base:          object,     提交基线（cloudUpdatedAt / members / relationships / titleAliases）
 *     graph:         object,     提交后的整树（members / relationships / titleAliases）
 *     validate:      Function,   现成的全树校验器（validateFamilyData 的封装）
 *   }
 *
 *   issue = {
 *     code?:     string,   // 机器可读，便于测试与国际化
 *     message:   string,   // 给用户看的一句话
 *     severity?: 'error' | 'warning'  // 缺省 'error'
 *     path?:     string,   // 可选定位，如 'members[3].birthDate'
 *   }
 *
 * 单个函数返回 null/undefined/[] 表示通过。
 *
 * ── 严重级别语义 ────────────────────────────────────────────────
 *   error   → 阻断提交（用户必须改）
 *   warning → 不阻断，只提示
 * 只有 error 会让 submit() 中止，避免「一堆提醒把正常提交卡死」。
 *
 * ── 当前状态 ────────────────────────────────────────────────────
 * 插槽已连通，但登记表为空：默认不拦任何东西，行为与改造前完全一致。
 * 后续往 SUBMIT_GUARDS 里加函数即可，无需改提交流程。
 */

/** @typedef {'error' | 'warning'} Severity */

/** 归一化：允许返回单个 issue、数组、null */
function normalizeIssues(raw) {
  if (raw === null || raw === undefined) return []
  const list = Array.isArray(raw) ? raw : [raw]
  return list
    .filter(it => it && typeof it === 'object')
    .map(it => ({
      code:     it.code ?? '',
      message:  String(it.message ?? '未知问题'),
      severity: it.severity === 'warning' ? 'warning' : 'error',
      path:     it.path ?? '',
    }))
}

/**
 * 跑一遍全部 guard。
 *
 * guard 内部抛异常不会中断提交 —— 校验器自身的 bug 不该阻塞用户，
 * 但会作为 warning 暴露出来，避免静默失败。
 *
 * @param {object} context 见文件头
 * @param {Array<Function>} [guards] 覆盖默认登记表（便于测试）
 * @returns {{ errors: object[], warnings: object[], issues: object[] }}
 */
export function runSubmitGuards(context, guards = SUBMIT_GUARDS) {
  const issues = []
  for (const guard of guards) {
    try {
      issues.push(...normalizeIssues(guard(context)))
    } catch (e) {
      issues.push({
        code:     'GUARD_THREW',
        message:  `校验未完成：${e?.message ?? e}`,
        severity: 'warning',
        path:     '',
      })
    }
  }
  const errors = issues.filter(it => it.severity === 'error')
  const warnings = issues.filter(it => it.severity === 'warning')
  return { errors, warnings, issues }
}

/** 把 issue 列表拼成一句给用户看的话（取第一条 error） */
export function describeGuards({ errors = [] } = {}) {
  if (!errors.length) return ''
  return errors[0].message
}

/**
 * 提交前校验登记表。
 *
 * 加校验就往这里 push 一个函数；签名见文件头。
 * 注意：本数组会被 runSubmitGuards 直接遍历，函数必须是纯的、不可变
 * 地读取 context（不要在这里改树）。
 */
export const SUBMIT_GUARDS = []
