#!/usr/bin/env node
/**
 * 双账号端到端验证（直接打真实后端，不经 UI）
 *
 * 为什么不走浏览器：
 *   同一浏览器只有一个 localStorage，两个账号会互相污染。
 *   这里用真实账号的 access_token 直接调 Supabase 与 Edge Function，
 *   验证的是「服务端契约 + 权限」这一层，UI 层需要人工确认。
 *
 * 覆盖：
 *   1. owner 首次发布（push_tree 建树）
 *   2. editor 调 push_tree → 必须 42501
 *   3. editor 提交变更包（基线校验）
 *   4. 基线过期提交 → 必须 BASE_STALE
 *   5. owner 审合列表按作者分组、editor 只看到自己的
 *   6. owner 接受前记账（未发布）→ 必须被 assertPublished 拒绝
 *   7. owner 推送 + 记账 → item = accepted
 *   8. editor 的本地基线落后 → 阻止提交
 *
 * 用法：node scripts/e2e-collab.mjs
 * 前置：.env 里的 VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY 可用
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// ── .env ─────────────────────────────────────────────────────
function loadEnv() {
  const raw = readFileSync(join(ROOT, '.env'), 'utf8')
  const out = {}
  for (const line of raw.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2]
  }
  return out
}

const env = loadEnv()
const SUPA = env.VITE_SUPABASE_URL
const KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!SUPA || !KEY) {
  console.error('缺少 VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY')
  process.exit(1)
}

const OWNER = { email: '306175578@qq.com', password: '123456' }
const EDITOR = { email: 'leecn4598@gmail.com', password: '123456' }

// ── 断言工具 ─────────────────────────────────────────────────
let pass = 0
let fail = 0
const failures = []

function ok(name, detail = '') {
  pass += 1
  console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`)
}

function bad(name, detail = '') {
  fail += 1
  failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
  console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`)
}

function check(name, cond, detail = '') {
  cond ? ok(name, detail) : bad(name, detail)
}

/** Edge Function 的错误码在 `error` 字段（PostgREST 的在 `code`），两处都要认 */
function errCode(data) {
  return String(data?.error ?? data?.code ?? '')
}

// ── HTTP ─────────────────────────────────────────────────────
async function login({ email, password }) {
  const res = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const data = await res.json()
  if (!data.access_token) throw new Error(`登录失败 ${email}: ${JSON.stringify(data)}`)
  return { token: data.access_token, userId: data.user.id, email: data.user.email }
}

/** 调 PostgREST / RPC，返回 { status, data, error } */
async function rpc(session, fn, args) {
  const res = await fetch(`${SUPA}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${session.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}

/** 调 Edge Function，返回 { status, data } */
async function edge(session, fn, body) {
  const res = await fetch(`${SUPA}/functions/v1/${fn}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${session.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}

async function selectRows(session, table, query) {
  const res = await fetch(`${SUPA}/rest/v1/${table}?${query}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${session.token}` },
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}

/** 直接写表（验证列级权限是否真的收回） */
async function insertRow(session, table, row) {
  const res = await fetch(`${SUPA}/rest/v1/${table}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${session.token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(row),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}

// ── 主流程 ───────────────────────────────────────────────────
const TREE_ID = `e2e-${Date.now()}`
const MEMBER_A = { id: 1, name: '端到端甲', gender: 'male' }
const MEMBER_B = { id: 2, name: '端到端乙', gender: 'female' }

function treePayload(name = 'E2E 验证谱') {
  return {
    id: TREE_ID,
    name,
    title_aliases: {},
    date_calendar: 'solar',
    marriage_policy: 'plural',
  }
}

function memberRow(m) {
  return {
    id: m.id,
    name: m.name,
    gender: m.gender,
    birth_date: null,
    death_date: null,
    birth_date_lunar: null,
    death_date_lunar: null,
    is_deceased: false,
    avatar: null,
    phones: [],
    notes: null,
    is_spouse_member: false,
    attrs: {},
  }
}

/** 读云端当前内容指纹（陈旧判定用，替代时间戳） */
async function contentHash(session, treeId) {
  const res = await fetch(`${SUPA}/rest/v1/trees?select=content_hash&id=eq.${encodeURIComponent(treeId)}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${session.token}` },
  })
  const rows = await res.json()
  return Array.isArray(rows) ? (rows[0]?.content_hash ?? null) : null
}

async function main() {
  console.log(`\n目标项目：${SUPA}`)
  console.log(`测试树 id：${TREE_ID}\n`)

  // ── 0. 登录 ──
  console.log('0. 登录两个账号')
  const owner = await login(OWNER)
  const editor = await login(EDITOR)
  check('owner 登录', Boolean(owner.token), owner.userId.slice(0, 8))
  check('editor 登录', Boolean(editor.token), editor.userId.slice(0, 8))
  check('两个账号不同', owner.userId !== editor.userId)

  // ── 1. owner 首次发布 ──
  console.log('\n1. owner 首次发布（建树）')
  const push1 = await rpc(owner, 'push_tree', {
    p_tree: treePayload(),
    p_members: [memberRow(MEMBER_A)],
    p_relationships: [],
    p_expected_updated_at: null,
  })
  check('push_tree 成功', push1.status === 200, `status=${push1.status}`)
  const ts1 = push1.data
  check('返回新时间戳', typeof ts1 === 'string', ts1)
  const hash1 = await contentHash(owner, TREE_ID)
  check('push 后云端有内容指纹', typeof hash1 === 'string' && hash1.length === 32, String(hash1))

  // 幂等：内容不变再 push 一次，版本号不得前进（旧模型会在这里白推一次）
  const pushAgain = await rpc(owner, 'push_tree', {
    p_tree: treePayload(),
    p_members: [memberRow(MEMBER_A)],
    p_relationships: [],
    p_expected_updated_at: null,
  })
  check('重复 push 同一内容成功', pushAgain.status === 200, `status=${pushAgain.status}`)
  check('内容未变 → 版本号不前进（幂等）', pushAgain.data === ts1, `${pushAgain.data} vs ${ts1}`)
  const hashAgain = await contentHash(owner, TREE_ID)
  check('内容未变 → 指纹不变', hashAgain === hash1, `${hashAgain} vs ${hash1}`)

  // ── 2. editor 无权写正式树 ──
  console.log('\n2. editor 直接写正式树必须被拒')
  const push2 = await rpc(editor, 'push_tree', {
    p_tree: treePayload(),
    p_members: [memberRow(MEMBER_A)],
    p_relationships: [],
    p_expected_updated_at: null,
  })
  check('editor push_tree 被拒', push2.status >= 400, `status=${push2.status}`)
  check(
    '拒绝码是 42501（不是 GM409）',
    errCode(push2.data) === '42501',
    `code=${errCode(push2.data)}`,
  )

  // ── 3. editor 直写 members 必须被拒 ──
  console.log('\n3. editor 直写 members 表必须被拒')
  const ins = await insertRow(editor, 'members', {
    id: 999, tree_id: TREE_ID, user_id: editor.userId, name: '越权成员',
  })
  check('editor INSERT members 被拒', ins.status >= 400, `status=${ins.status}`)

  // ── 4. 建协作者关系（需要 owner 邀请 + editor 接受） ──
  console.log('\n4. 邀请 editor 成为协作者')
  const invite = await edge(owner, 'invite-tree', { action: 'create', treeId: TREE_ID })
  check('创建邀请', invite.status === 200, `status=${invite.status}`)
  const token = invite.data?.token ?? invite.data?.invite?.token
  check('拿到邀请 token', Boolean(token), token ? String(token).slice(0, 8) : 'none')

  if (!token) {
    bad('无法继续：邀请创建失败', JSON.stringify(invite.data).slice(0, 200))
    return report()
  }

  const accept = await edge(editor, 'invite-tree', { action: 'accept', token })
  check('editor 接受邀请', accept.status === 200, `status=${accept.status}`)

  // ── 5. 基线校验 ──
  console.log('\n5. 变更包基线校验')
  const staleSubmit = await edge(editor, 'tree-changes', {
    action: 'submit',
    treeId: TREE_ID,
    basedOnUpdatedAt: '2020-01-01T00:00:00.000000+00:00',
    items: [{
      kind: 'member_add',
      targetMemberId: 2,
      targetRelationId: null,
      before: {},
      after: { id: 2, name: '端到端乙', gender: 'female' },
    }],
  })
  check(
    '基线过期 → BASE_STALE',
    errCode(staleSubmit.data) === 'BASE_STALE',
    `code=${errCode(staleSubmit.data)}`,
  )

  const submit = await edge(editor, 'tree-changes', {
    action: 'submit',
    treeId: TREE_ID,
    basedOnUpdatedAt: ts1,
    basedOnHash: hash1,
    items: [{
      kind: 'member_add',
      targetMemberId: 2,
      targetRelationId: null,
      before: {},
      after: { id: 2, name: '端到端乙', gender: 'female' },
    }],
  })
  check('基线正确 → 提交成功', submit.status === 200, `status=${submit.status}`)
  const submissionId = submit.data?.submission?.id
  const itemId = submit.data?.submission?.items?.[0]?.id
  check('拿到 submission id', Boolean(submissionId), String(submissionId).slice(0, 8))
  check(
    '提交响应带 item id（回归：insert 未 .select() 时全为 undefined）',
    Boolean(itemId),
    String(itemId).slice(0, 8),
  )

  // ── 6. owner 列表按作者分组 ──
  console.log('\n6. 审合列表的形状（前端 bug 的根源）')
  const ownerList = await edge(owner, 'tree-changes', { action: 'list', treeId: TREE_ID })
  check('owner list 成功', ownerList.status === 200, `status=${ownerList.status}`)
  check('owner 响应含 groups', Array.isArray(ownerList.data?.groups), `keys=${Object.keys(ownerList.data ?? {}).join(',')}`)
  check(
    'owner 响应不含 submissions',
    ownerList.data?.submissions === undefined,
    '这正是 useChangeReview 必须兼容两种形状的原因',
  )

  const editorList = await edge(editor, 'tree-changes', { action: 'list', treeId: TREE_ID })
  check('editor list 成功', editorList.status === 200, `status=${editorList.status}`)
  check('editor 响应含 submissions', Array.isArray(editorList.data?.submissions), `keys=${Object.keys(editorList.data ?? {}).join(',')}`)
  check(
    'editor 响应携带云端内容指纹',
    typeof editorList.data?.contentHash === 'string' && editorList.data.contentHash.length === 32,
    String(editorList.data?.contentHash),
  )
  check(
    '提交的包记录了 basedOnHash',
    editorList.data?.submissions?.[0]?.basedOnHash === hash1,
    `${editorList.data?.submissions?.[0]?.basedOnHash} vs ${hash1}`,
  )
  check(
    'editor 响应不含 groups',
    editorList.data?.groups === undefined,
    '修复前前端只读 groups，所以协作者永远空白',
  )
  check(
    'editor 只看到自己的包',
    (editorList.data?.submissions ?? []).every(s => s.authorId === editor.userId),
  )

  // ── 7. 未发布就记账必须被拒 ──
  console.log('\n7. 未发布就记账 → assertPublished 必须拒绝')
  // 直接拿「当前云端时间戳」记账。云端根本没因为审合而变化，
  // 只比较时间戳相等的实现会放行——这正是被修掉的漏洞。
  const early = await edge(owner, 'tree-changes', {
    action: 'resolveItem',
    submissionId,
    itemId,
    decision: 'accept',
    appliedUpdatedAt: ts1,
  })
  check(
    '未发布记账被拒（云端未越过基线）',
    errCode(early.data) === 'NOT_PUBLISHED',
    `status=${early.status} code=${errCode(early.data)}`,
  )

  const stillPending = await edge(owner, 'tree-changes', { action: 'get', submissionId })
  check(
    '被拒后条目仍是 pending（没有留下假 accepted）',
    stillPending.data?.submission?.counts?.accepted === 0,
    JSON.stringify(stillPending.data?.submission?.counts ?? {}),
  )

  // ── 8. owner 发布，再记账 ──
  console.log('\n8. owner 发布 + 记账（两段式）')
  const push3 = await rpc(owner, 'push_tree', {
    p_tree: treePayload(),
    p_members: [memberRow(MEMBER_A), memberRow(MEMBER_B)],
    p_relationships: [],
    p_expected_updated_at: ts1,
  })
  check('owner 第二次 push 成功', push3.status === 200, `status=${push3.status}`)
  const ts2 = push3.data
  check('时间戳推进', typeof ts2 === 'string' && ts2 !== ts1, `${ts1} → ${ts2}`)

  const resolve = await edge(owner, 'tree-changes', {
    action: 'resolveItem',
    submissionId,
    itemId,
    decision: 'accept',
    appliedUpdatedAt: ts2,
  })
  check('发布后记账成功', resolve.status === 200, `status=${resolve.status}`)

  const afterList = await edge(owner, 'tree-changes', { action: 'list', treeId: TREE_ID })
  const counts = afterList.data?.groups?.[0]?.submissions?.[0]?.counts
  check('item 已记为 accepted', counts?.accepted === 1, JSON.stringify(counts))

  // ── 9. 乐观锁 ──
  console.log('\n9. owner 多设备乐观锁')
  const conflict = await rpc(owner, 'push_tree', {
    p_tree: treePayload(),
    p_members: [memberRow(MEMBER_A)],
    p_relationships: [],
    p_expected_updated_at: ts1, // 已被 ts2 取代
  })
  check('旧 expected_updated_at → GM409', errCode(conflict.data) === 'GM409', `code=${errCode(conflict.data)}`)

  // ── 10. 结构校验 ──
  console.log('\n10. 结构校验（GT001 关系悬空）')
  const gt = await rpc(owner, 'push_tree', {
    p_tree: treePayload(),
    p_members: [memberRow(MEMBER_A)],
    p_relationships: [{ id: 1, member_id: 1, related_id: 777, relation_type: 'child', attrs: {} }],
    p_expected_updated_at: ts2,
  })
  check('悬空关系被拒', gt.status >= 400, `status=${gt.status}`)
  check('错误码 22023', errCode(gt.data) === '22023', `code=${errCode(gt.data)}`)

  // ── 清理 ──
  console.log('\n清理测试数据')
  const del = await fetch(`${SUPA}/rest/v1/trees?id=eq.${TREE_ID}`, {
    method: 'DELETE',
    headers: { apikey: KEY, Authorization: `Bearer ${owner.token}` },
  })
  check('删除测试树', del.status < 400, `status=${del.status}`)

  report()
}

function report() {
  console.log(`\n${'─'.repeat(52)}`)
  console.log(`通过 ${pass} · 失败 ${fail}`)
  if (fail) {
    console.log('\n失败项：')
    failures.forEach(f => console.log(`  - ${f}`))
  }
  console.log(`${'─'.repeat(52)}\n`)
  process.exit(fail ? 1 : 0)
}

main().catch(e => {
  console.error('\n脚本异常：', e)
  process.exit(2)
})
