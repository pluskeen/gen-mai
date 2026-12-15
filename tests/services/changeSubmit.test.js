import { beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({
  invoke: vi.fn(),
}))

vi.mock('../../src/services/supabaseClient.js', () => ({
  supabase: { functions: { invoke: mock.invoke } },
}))

const { FunctionsHttpError } = await import('@supabase/supabase-js')
const {
  ChangeSubmitError,
  MAX_ITEMS_PER_SUBMISSION,
  getChange,
  listChanges,
  resolveAllChanges,
  resolveChangeItem,
  submitChanges,
  withdrawChange,
} = await import('../../src/services/changeSubmit.js')

beforeEach(() => {
  mock.invoke.mockReset()
  mock.invoke.mockResolvedValue({ data: { ok: true }, error: null })
})

describe('submitChanges · 前置校验', () => {
  it('缺少 treeId 直接抛，不发请求', () => {
    expect(() => submitChanges({ basedOnUpdatedAt: 'ts', items: [{}] }))
      .toThrow(ChangeSubmitError)
    expect(mock.invoke).not.toHaveBeenCalled()
  })

  it('没有基线（未拉取过云端）时按 BASE_STALE 提示，不发请求', () => {
    expect(() => submitChanges({ treeId: 't1', items: [{}] }))
      .toThrow('还未拉取过云端版本，请先同步')
    expect(mock.invoke).not.toHaveBeenCalled()
  })

  it('空条目直接拒', () => {
    expect(() => submitChanges({ treeId: 't1', basedOnUpdatedAt: 'ts', items: [] }))
      .toThrow('没有需要提交的改动')
  })

  it('超过单包上限时提示分批', () => {
    const items = Array.from({ length: MAX_ITEMS_PER_SUBMISSION + 1 }, () => ({}))
    expect(() => submitChanges({ treeId: 't1', basedOnUpdatedAt: 'ts', items }))
      .toThrow(`单次最多 ${MAX_ITEMS_PER_SUBMISSION} 条，请分批提交`)
  })
})

describe('submitChanges · 请求体', () => {
  it('时间戳原样透传，不经过 Date（微秒精度不能截断）', async () => {
    const micro = '2026-12-15T06:47:31.123456+00:00'
    await submitChanges({
      treeId: 't1',
      basedOnUpdatedAt: micro,
      items: [{ kind: 'member_add', targetMemberId: 9, before: {}, after: { id: 9, name: '甲' } }],
    })
    const body = mock.invoke.mock.calls[0][1].body
    expect(body.basedOnUpdatedAt).toBe(micro)
    expect(body.action).toBe('submit')
  })

  it('只提交约定的五个字段，多余字段丢掉', async () => {
    await submitChanges({
      treeId: 't1',
      basedOnUpdatedAt: 'ts',
      items: [{
        kind: 'member_update',
        targetMemberId: 1,
        before: { name: '甲' },
        after: { name: '乙' },
        status: 'pending',
        id: 'item-1',
      }],
    })
    const [item] = mock.invoke.mock.calls[0][1].body.items
    expect(item).toEqual({
      kind: 'member_update',
      targetMemberId: 1,
      targetRelationId: null,
      before: { name: '甲' },
      after: { name: '乙' },
    })
  })

  it('调用 tree-changes 函数', async () => {
    await submitChanges({ treeId: 't1', basedOnUpdatedAt: 'ts', items: [{ kind: 'member_add', after: {} }] })
    expect(mock.invoke.mock.calls[0][0]).toBe('tree-changes')
  })
})

describe('错误码解析', () => {
  it('解析 FunctionsHttpError 里的 error code 与 message', async () => {
    mock.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(
        JSON.stringify({ error: 'BASE_STALE', message: '云端已更新，请先合并再提交' }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      )),
    })

    await expect(
      submitChanges({ treeId: 't1', basedOnUpdatedAt: 'ts', items: [{ kind: 'member_add', after: {} }] }),
    ).rejects.toMatchObject({ code: 'BASE_STALE', message: '云端已更新，请先合并再提交' })
  })

  it('响应体不是 JSON 时退回本地文案表', async () => {
    mock.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response('bad gateway', { status: 502 })),
    })

    const err = await submitChanges({
      treeId: 't1',
      basedOnUpdatedAt: 'ts',
      items: [{ kind: 'member_add', after: {} }],
    }).catch(e => e)
    expect(err).toBeInstanceOf(ChangeSubmitError)
    expect(err.code).toBeNull()
    expect(err.message).toBe('请求失败，请稍后重试')
  })

  it('data 里带 error 时也按码抛出', async () => {
    mock.invoke.mockResolvedValue({ data: { error: 'NOT_PUBLISHED' }, error: null })
    await expect(listChanges({ treeId: 't1' }))
      .rejects.toMatchObject({ code: 'NOT_PUBLISHED', message: '还没发布到云端，请先同步' })
  })
})

describe('各 action 的调用参数', () => {
  it('list 透传过滤条件', async () => {
    await listChanges({ treeId: 't1', status: 'pending', limit: 20, cursor: 'c1' })
    expect(mock.invoke.mock.calls[0][1].body).toEqual({
      action: 'list', treeId: 't1', status: 'pending', limit: 20, cursor: 'c1',
    })
  })

  it('get / withdraw 只传 id', async () => {
    await getChange('s1')
    expect(mock.invoke.mock.calls[0][1].body).toEqual({ action: 'get', submissionId: 's1' })
    await withdrawChange('s1')
    expect(mock.invoke.mock.calls[1][1].body).toEqual({ action: 'withdraw', submissionId: 's1' })
  })

  it('resolveItem 带 appliedUpdatedAt', async () => {
    await resolveChangeItem({
      submissionId: 's1', itemId: 'i1', decision: 'accept', appliedUpdatedAt: 'ts', note: '收到',
    })
    expect(mock.invoke.mock.calls[0][1].body).toEqual({
      action: 'resolveItem',
      submissionId: 's1',
      itemId: 'i1',
      decision: 'accept',
      appliedUpdatedAt: 'ts',
      note: '收到',
    })
  })

  it('resolveAll 带 appliedUpdatedAt', async () => {
    await resolveAllChanges({ submissionId: 's1', decision: 'reject' })
    expect(mock.invoke.mock.calls[0][1].body).toEqual({
      action: 'resolveAll',
      submissionId: 's1',
      decision: 'reject',
      appliedUpdatedAt: undefined,
      note: undefined,
    })
  })
})
