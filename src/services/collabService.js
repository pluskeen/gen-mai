import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabaseClient'

/**
 * 调用 invite-tree Edge Function。
 * 统一 POST + { action, ... }；解析 FunctionsHttpError 中的 error code。
 */
async function invokeInvite(body) {
  const { data, error } = await supabase.functions.invoke('invite-tree', {
    body,
  })

  if (error) {
    let code = null
    let message = error.message || '请求失败'
    if (error instanceof FunctionsHttpError) {
      try {
        const payload = await error.context.json()
        if (payload?.error) code = payload.error
        if (payload?.message) message = payload.message
      } catch {
        // ignore parse failure
      }
    } else if (data?.error) {
      code = data.error
      message = data.message || message
    }
    const err = new Error(message)
    err.code = code
    throw err
  }

  if (data?.error) {
    const err = new Error(data.message || '请求失败')
    err.code = data.error
    throw err
  }

  return data
}

/**
 * 创建邀请链接。
 * 协作只有「可编辑」一种角色，因此不再需要 role 参数。
 * @param {string} treeId
 */
export function createInvite(treeId) {
  return invokeInvite({ action: 'create', treeId })
}

/** 预览邀请：树名 + 邀请人展示名等（可匿名） @param {string} token */
export function previewInvite(token) {
  return invokeInvite({ action: 'preview', token })
}

/** @param {string} token */
export function acceptInvite(token) {
  return invokeInvite({ action: 'accept', token })
}

/** @param {string} inviteId */
export function revokeInvite(inviteId) {
  return invokeInvite({ action: 'revokeInvite', inviteId })
}

/** @param {string} treeId @param {string} userId */
export function removeCollaborator(treeId, userId) {
  return invokeInvite({ action: 'removeCollaborator', treeId, userId })
}

/** @param {string} treeId */
export function leaveCollaborator(treeId) {
  return invokeInvite({ action: 'leave', treeId })
}

/**
 * 查族谱拥有者（完整邮箱）。
 * @param {string} treeId
 * @returns {Promise<{ ownerName: string, ownerEmail: string|null, treeName: string }>}
 */
export function getTreeOwner(treeId) {
  return invokeInvite({ action: 'getTreeOwner', treeId })
}

/** @param {string} treeId */
export async function listInvites(treeId) {
  const data = await invokeInvite({ action: 'listInvites', treeId })
  return data?.invites ?? []
}

/** @param {string} treeId */
export async function listCollaborators(treeId) {
  const data = await invokeInvite({ action: 'listCollaborators', treeId })
  return data?.collaborators ?? []
}
