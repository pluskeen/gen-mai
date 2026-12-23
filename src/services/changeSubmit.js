/**
 * changeSubmit.js
 * 调用 tree-changes Edge Function 的唯一入口。
 *
 * 约定（文档 §4）：
 *   - 全部 POST + { action, ... }
 *   - 时间戳字符串原样透传，绝不 new Date()/toISOString()
 *     （trees.updated_at 是微秒精度，转一次就永久 BASE_STALE）
 *   - 错误按 code 判定，不匹配 message
 */
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabaseClient'

/** 单包条目上限，与服务端 MAX_ITEMS_PER_SUBMISSION 一致 */
export const MAX_ITEMS_PER_SUBMISSION = 500

/** 按上限把 diff 切成多包；保持原顺序，避免拆散依赖方向 */
export function chunkSubmissionItems(items, size = MAX_ITEMS_PER_SUBMISSION) {
  const list = Array.isArray(items) ? items : []
  const chunkSize = Number.isFinite(size) && size > 0 ? Math.floor(size) : MAX_ITEMS_PER_SUBMISSION
  const chunks = []
  for (let i = 0; i < list.length; i += chunkSize) {
    chunks.push(list.slice(i, i + chunkSize))
  }
  return chunks
}

/** 错误码 -> 面向用户的文案（只讲事实与后果，§8.6） */
const MESSAGES = {
  INVALID_PARAMS:          '提交内容有误，请检查后重试',
  UNAUTHORIZED:            '登录已失效，请重新登录',
  TREE_NOT_FOUND:          '族谱不存在',
  NOT_COLLABORATOR:        '你已不在该族谱的协作名单中',
  NOT_TREE_OWNER:          '只有族谱所有者可以合并变更',
  BASE_STALE:              '云端已更新，请先合并再提交',
  SUBMISSION_NOT_FOUND:    '变更包不存在',
  SUBMISSION_NOT_PENDING:  '该提交已被处理',
  ITEM_NOT_PENDING:        '该提交已处理完成',
  ORDER_LOCKED:            '需先合并该协作者更早的提交',
  VALIDATION_FAILED:       '数据校验未通过，请先修正后再提交',
}

export class ChangeSubmitError extends Error {
  constructor(code, message, issues = null) {
    super(message || MESSAGES[code] || '请求失败')
    this.name = 'ChangeSubmitError'
    this.code = code ?? null
    /** 提交前校验的明细（errors / warnings / issues），非校验错误时为 null */
    this.issues = issues
  }
}

/**
 * owner 本机尚未上云的树：list 返回 TREE_NOT_FOUND 是预期空结果，不是查询失败。
 * editor、或本机已有云端时间戳的树，仍按失败处理（§8.2）。
 * 不得用 getCloudUpdatedAt()==null 代替本机时间戳：查询出错时它也返回 null。
 */
export function isOwnerUnuploadedTreeNotFound(error, { myRole, localCloudTs } = {}) {
  if (error?.code !== 'TREE_NOT_FOUND') return false
  if (myRole === 'editor') return false
  return !localCloudTs
}

async function invoke(body) {
  const { data, error } = await supabase.functions.invoke('tree-changes', { body })

  if (error) {
    let code = null
    let message = null
    if (error instanceof FunctionsHttpError) {
      try {
        const payload = await error.context.json()
        code = payload?.error ?? null
        message = payload?.message ?? null
      } catch {
        // 响应体不是 JSON（网关错误等），落到通用文案
      }
    }
    // 响应体不是 JSON（网关 502 等）时没有可用 code，给通用文案而不是 SDK 的英文原文
    throw new ChangeSubmitError(code, message ?? MESSAGES[code] ?? '请求失败，请稍后重试')
  }

  if (data?.error) {
    throw new ChangeSubmitError(data.error, data.message ?? MESSAGES[data.error])
  }

  return data
}

/**
 * 提交变更包。
 * @param {object} params
 * @param {string} params.treeId
 * @param {string} params.basedOnUpdatedAt 基于的正式版时间戳（原样字符串）
 * @param {object[]} params.items
 * @returns {Promise<{ submission: object }>}
 */
export function submitChanges({ treeId, basedOnUpdatedAt, basedOnHash, items }) {
  if (!treeId) throw new ChangeSubmitError('INVALID_PARAMS', '缺少族谱')
  if (!basedOnUpdatedAt) {
    throw new ChangeSubmitError('BASE_STALE', '还未拉取过云端版本，请先同步')
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new ChangeSubmitError('INVALID_PARAMS', '没有需要提交的改动')
  }
  if (items.length > MAX_ITEMS_PER_SUBMISSION) {
    throw new ChangeSubmitError(
      'INVALID_PARAMS',
      `单次最多 ${MAX_ITEMS_PER_SUBMISSION} 条，请分批提交`,
    )
  }



  const payload = items.map(item => ({
    kind:             item.kind,
    targetMemberId:   item.targetMemberId ?? null,
    targetRelationId: item.targetRelationId ?? null,
    before:           item.before ?? {},
    after:            item.after ?? {},
  }))

  return invoke({ action: 'submit', treeId, basedOnUpdatedAt, basedOnHash, items: payload })
}

/**
 * 列表。owner 返回 groups（按作者分组），editor 返回 submissions（仅自己的）。
 * @returns {Promise<{ role: string, updatedAt: string, groups?: object[], submissions?: object[], nextCursor: string|null }>}
 */
export function listChanges({ treeId, status, limit, cursor } = {}) {
  return invoke({ action: 'list', treeId, status, limit, cursor })
}

/** 单个变更包详情（包头 + items） */
export function getChange(submissionId) {
  return invoke({ action: 'get', submissionId })
}

/**
 * 整包审合：状态当场写库（§11）。
 * accept = 内容已写入 owner 本地；是否已发布由 resolved_at 与 trees.updated_at 推导。
 * @param {object} params
 * @param {string} params.submissionId
 * @param {'accept'|'reject'} params.decision
 * @param {string} [params.note]
 */
export function resolveAllChanges({ submissionId, decision, note }) {
  return invoke({ action: 'resolveAll', submissionId, decision, note })
}
