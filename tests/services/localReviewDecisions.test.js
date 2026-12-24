import { beforeEach, describe, expect, it } from 'vitest'
import {
  addAcceptedSubmissions,
  addRejectedSubmissions,
  clearAcceptedSubmissions,
  getAcceptedSubmissions,
  getRejectedSubmissions,
  localResolvePayload,
  retainAcceptedSubmissions,
  settleLocalResolved,
} from '../../src/services/localReviewDecisions.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

/**
 * 本机「已合并、待同步」清单。
 *
 * 接受时服务端状态不动（仍 pending），所以「哪些包已写进本机」只有本机能记。
 * 它会随树一起删除；丢了不丢数据 —— 服务端仍是 pending，重新合并即可。
 */
installLocalStorageMock()

const TREE = 'tree-1'

beforeEach(() => {
  localStorage.clear()
})

describe('localReviewDecisions · 本机待同步清单', () => {
  it('初始为空', () => {
    expect(getAcceptedSubmissions(TREE)).toEqual([])
  })

  it('追加去重，保持顺序', () => {
    addAcceptedSubmissions(TREE, ['s1'])
    const all = addAcceptedSubmissions(TREE, ['s2', 's1'])
    expect(all).toEqual(['s1', 's2'])
    expect(getAcceptedSubmissions(TREE)).toEqual(['s1', 's2'])
  })

  it('按树隔离', () => {
    addAcceptedSubmissions(TREE, ['s1'])
    expect(getAcceptedSubmissions('tree-2')).toEqual([])
  })

  it('只保留仍然有效的 id（服务端已结案的会被剔除）', () => {
    addAcceptedSubmissions(TREE, ['s1', 's2'])
    const next = retainAcceptedSubmissions(TREE, ['s2'])
    expect(next).toEqual(['s2'])
    expect(getAcceptedSubmissions(TREE)).toEqual(['s2'])
  })

  it('清空后 key 一并移除（不留孤儿键）', () => {
    addAcceptedSubmissions(TREE, ['s1'])
    clearAcceptedSubmissions(TREE)
    expect(getAcceptedSubmissions(TREE)).toEqual([])
    expect(localStorage.getItem(`zu_pu_accepted_subs_${TREE}`)).toBeNull()
  })

  it('内容损坏时按空清单处理，不抛错', () => {
    localStorage.setItem(`zu_pu_accepted_subs_${TREE}`, '{not json')
    expect(getAcceptedSubmissions(TREE)).toEqual([])
    localStorage.setItem(`zu_pu_accepted_subs_${TREE}`, JSON.stringify({ a: 1 }))
    expect(getAcceptedSubmissions(TREE)).toEqual([])
  })

  it('非字符串 id 被过滤掉', () => {
    localStorage.setItem(`zu_pu_accepted_subs_${TREE}`, JSON.stringify(['s1', 2, null, '']))
    expect(getAcceptedSubmissions(TREE)).toEqual(['s1'])
  })
})

/**
 * 同步成功后只清「这次真的传上去」的 id。
 *
 * 抽屉里的「同步」可以带着显式清单调用 pushGuarded，那份清单可能只覆盖
 * 本机的一部分决定；其余包的内容已随这次整树推送进了正式版，但服务端
 * 仍是 pending。整份清空会让它们从本机消失、云端又没结案。
 */
describe('localReviewDecisions · 同步后按实际提交的清单收敛', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('只清传上去的 id，其余决定保留', () => {
    addAcceptedSubmissions(TREE, ['s1', 's2'])
    addRejectedSubmissions(TREE, [{ id: 's3', note: '不合适' }, { id: 's4' }])

    settleLocalResolved(TREE, {
      resolvingSubmissionIds: ['s2'],
      rejectingSubmissions: [{ id: 's3', note: '不合适' }],
    })

    expect(getAcceptedSubmissions(TREE)).toEqual(['s1'])
    expect(getRejectedSubmissions(TREE).map(e => e.id)).toEqual(['s4'])
  })

  it('全部传上去（localResolvePayload）后两份清单都清空', () => {
    addAcceptedSubmissions(TREE, ['s1'])
    addRejectedSubmissions(TREE, [{ id: 's2', note: null }])

    settleLocalResolved(TREE, localResolvePayload(TREE))

    expect(getAcceptedSubmissions(TREE)).toEqual([])
    expect(getRejectedSubmissions(TREE)).toEqual([])
  })

  it('清单为 null 时不动本机决定', () => {
    addAcceptedSubmissions(TREE, ['s1'])

    settleLocalResolved(TREE, { resolvingSubmissionIds: null, rejectingSubmissions: null })

    expect(getAcceptedSubmissions(TREE)).toEqual(['s1'])
  })
})
