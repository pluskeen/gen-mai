import { beforeEach, describe, expect, it } from 'vitest'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'
import {
  clearSubmittedBase,
  getSubmittedBase,
  saveSubmittedBase,
} from '../../src/services/changeBase.js'

/**
 * 基线存储：协作者 diff 的参照物。
 * 两条硬约束：键按树隔离；cloudUpdatedAt 原样字符串（微秒精度不能丢）。
 */

installLocalStorageMock()

const TREE_A = 'tree-a'
const TREE_B = 'tree-b'

beforeEach(() => {
  localStorage.clear()
})

describe('getSubmittedBase', () => {
  it('没有基线时返回 null', () => {
    expect(getSubmittedBase(TREE_A)).toBeNull()
  })

  it('treeId 为空时返回 null', () => {
    expect(getSubmittedBase('')).toBeNull()
    expect(getSubmittedBase(undefined)).toBeNull()
  })

  it('缺少 cloudUpdatedAt 视为无效基线', () => {
    localStorage.setItem('zu_pu_submitted_base_' + TREE_A, JSON.stringify({ members: [{ id: 1 }] }))
    expect(getSubmittedBase(TREE_A)).toBeNull()
  })

  it('损坏的 JSON 不抛错', () => {
    localStorage.setItem('zu_pu_submitted_base_' + TREE_A, '{oops')
    expect(getSubmittedBase(TREE_A)).toBeNull()
  })

  it('字段缺失时补成空结构', () => {
    saveSubmittedBase(TREE_A, { cloudUpdatedAt: '2026-12-15T06:47:31.123456+00:00' })
    expect(getSubmittedBase(TREE_A)).toEqual({
      cloudUpdatedAt: '2026-12-15T06:47:31.123456+00:00',
      cloudHash: null,
      members: [],
      relationships: [],
      titleAliases: {},
    })
  })

  it('titleAliases 是数组时按对象兜底', () => {
    saveSubmittedBase(TREE_A, { cloudUpdatedAt: '2026-12-15T06:47:31.123456+00:00', titleAliases: ['a'] })
    expect(getSubmittedBase(TREE_A).titleAliases).toEqual({})
  })

  /**
   * v1 基线（无 version 字段）可能是「本机还没装载就建基线」留下的空图，
   * 内容看不出异常，只能按版本号一次性作废。这里锁定「读到就丢弃并清键」。
   */
  it('旧版本基线读取时作废并清掉，避免整棵树被判成新增', () => {
    const raw = JSON.stringify({ cloudUpdatedAt: 'ts', members: [], relationships: [] })
    localStorage.setItem('zu_pu_submitted_base_' + TREE_A, raw)

    expect(getSubmittedBase(TREE_A)).toBeNull()
    expect(localStorage.getItem('zu_pu_submitted_base_' + TREE_A)).toBeNull()
  })

  it('新写入的基线带版本号，可被正常读回', () => {
    saveSubmittedBase(TREE_A, { cloudUpdatedAt: 'ts' })
    const raw = JSON.parse(localStorage.getItem('zu_pu_submitted_base_' + TREE_A))
    expect(raw.version).toBe(3)
    expect(getSubmittedBase(TREE_A)?.cloudUpdatedAt).toBe('ts')
  })

  it('云端内容指纹随基线一起持久化（v3 起，陈旧判定依赖它）', () => {
    saveSubmittedBase(TREE_A, { cloudUpdatedAt: 'ts', cloudHash: 'abc123' })
    expect(getSubmittedBase(TREE_A)?.cloudHash).toBe('abc123')
  })

  it('v2 基线（无 cloudHash）读取时作废重建', () => {
    localStorage.setItem(
      'zu_pu_submitted_base_' + TREE_A,
      JSON.stringify({ version: 2, cloudUpdatedAt: 'ts', members: [], relationships: [] }),
    )
    expect(getSubmittedBase(TREE_A)).toBeNull()
  })
})

describe('saveSubmittedBase', () => {
  it('微秒级时间戳原样保留（不被 Date 截断）', () => {
    const ts = '2026-12-15T06:47:31.123456+00:00'
    saveSubmittedBase(TREE_A, { cloudUpdatedAt: ts })
    expect(getSubmittedBase(TREE_A).cloudUpdatedAt).toBe(ts)
  })

  it('按树隔离，互不覆盖', () => {
    saveSubmittedBase(TREE_A, { cloudUpdatedAt: 'ts-a', members: [{ id: 1 }] })
    saveSubmittedBase(TREE_B, { cloudUpdatedAt: 'ts-b', members: [{ id: 2 }] })

    expect(getSubmittedBase(TREE_A).cloudUpdatedAt).toBe('ts-a')
    expect(getSubmittedBase(TREE_B).cloudUpdatedAt).toBe('ts-b')
    expect(getSubmittedBase(TREE_A).members).toEqual([{ id: 1 }])
  })

  it('重复保存为整体替换，不合并旧快照', () => {
    saveSubmittedBase(TREE_A, { cloudUpdatedAt: 'ts-1', members: [{ id: 1 }, { id: 2 }] })
    saveSubmittedBase(TREE_A, { cloudUpdatedAt: 'ts-2', members: [{ id: 3 }] })

    expect(getSubmittedBase(TREE_A)).toMatchObject({
      cloudUpdatedAt: 'ts-2',
      members: [{ id: 3 }],
    })
  })

  it('缺少 cloudUpdatedAt 时拒绝写入', () => {
    saveSubmittedBase(TREE_A, { members: [{ id: 1 }] })
    expect(localStorage.getItem('zu_pu_submitted_base_' + TREE_A)).toBeNull()
  })
})

describe('clearSubmittedBase', () => {
  it('只清指定树', () => {
    saveSubmittedBase(TREE_A, { cloudUpdatedAt: 'ts-a' })
    saveSubmittedBase(TREE_B, { cloudUpdatedAt: 'ts-b' })

    clearSubmittedBase(TREE_A)

    expect(getSubmittedBase(TREE_A)).toBeNull()
    expect(getSubmittedBase(TREE_B)?.cloudUpdatedAt).toBe('ts-b')
  })

  it('清空不存在的基线不抛错', () => {
    expect(() => clearSubmittedBase(TREE_A)).not.toThrow()
    expect(() => clearSubmittedBase(undefined)).not.toThrow()
  })
})
