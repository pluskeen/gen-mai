import { describe, expect, it } from 'vitest'
import { materializeGraph } from '../../src/services/changeMaterialize.js'

/**
 * 跨设备物化（§11.4 ③）：把「已接受未发布」的包重放到本机图。
 *
 * 三条硬约束都在这里回归：
 *   1. 幂等：已应用过的包重放 → 全部 skipped，不报冲突
 *   2. 顺序：后一个包可以依赖前一个包新增的成员
 *   3. 不静默覆盖：真冲突就整包跳过并报告
 */

const member = (id, name, extra = {}) => ({ id, name, gender: 'male', ...extra })

const addItem = (itemId, memberId, name, extra = {}) => ({
  id: itemId,
  kind: 'member_add',
  targetMemberId: memberId,
  before: {},
  after: { id: memberId, name, gender: 'male', ...extra },
})

const sub = (id, createdAt, items) => ({ id, createdAt, status: 'accepted', items })

const graphOf = (members = [], relationships = []) => ({
  members,
  relationships,
  titleAliases: {},
})

describe('materializeGraph', () => {
  it('把未发布的包写进本机图', () => {
    const { graph, applied, skipped } = materializeGraph(
      graphOf([member(1, '甲')]),
      [sub('s1', '2026-12-16T10:00:00Z', [addItem('i1', 9, '新人')])],
    )

    expect(graph.members.map(m => m.id)).toEqual([1, 9])
    expect(applied).toHaveLength(1)
    expect(applied[0].submissionId).toBe('s1')
    expect(skipped).toEqual([])
  })

  it('幂等：已应用过的包重放全部 skipped，不报冲突', () => {
    // 本机已经有 9 号成员（内容一致）= 这个包已经物化过
    const { applied, skipped } = materializeGraph(
      graphOf([member(1, '甲'), member(9, '新人')]),
      [sub('s1', '2026-12-16T10:00:00Z', [addItem('i1', 9, '新人')])],
    )

    expect(skipped).toEqual([])
    expect(applied).toHaveLength(1)
    // 内容一致 → 落到 skipped 条目，但整包不算失败
    expect(applied[0].skipped).toBe(1)
    expect(applied[0].appliedIds).toEqual([])
  })

  it('按 created_at 正序应用：后一个包可以依赖前一个包新增的成员', () => {
    // 故意把晚的包排在前面：函数内部必须自己排序
    const later = sub('s2', '2026-12-16T11:00:00Z', [{
      id: 'i2',
      kind: 'relation_add',
      targetRelationId: 100,
      before: {},
      after: { id: 100, memberId: 1, relatedId: 9, relationType: 'child', attrs: {} },
    }])
    const earlier = sub('s1', '2026-12-16T10:00:00Z', [addItem('i1', 9, '新人')])

    const { graph, applied, skipped } = materializeGraph(
      graphOf([member(1, '甲')]),
      [later, earlier],
    )

    expect(skipped).toEqual([])
    expect(applied.map(a => a.submissionId)).toEqual(['s1', 's2'])
    expect(graph.members.map(m => m.id)).toEqual([1, 9])
    expect(graph.relationships).toHaveLength(1)
  })

  it('真冲突 → 整包跳过并给出原因，不静默覆盖', () => {
    // id 9 已被另一个人（内容不同）占用 = 真冲突
    const { graph, applied, skipped } = materializeGraph(
      graphOf([member(1, '甲'), member(9, '另一个新人')]),
      [sub('s1', '2026-12-16T10:00:00Z', [addItem('i1', 9, '新人')])],
    )

    expect(applied).toEqual([])
    expect(skipped).toHaveLength(1)
    expect(skipped[0].submissionId).toBe('s1')
    expect(graph.members).toHaveLength(2)
    // 本机内容没被改写
    expect(graph.members[1].name).toBe('另一个新人')
  })

  it('依赖缺失 → 整包跳过（不做局部应用）', () => {
    const { applied, skipped } = materializeGraph(
      graphOf([member(1, '甲')]),
      [sub('s1', '2026-12-16T10:00:00Z', [{
        id: 'i1',
        kind: 'relation_add',
        targetRelationId: 100,
        before: {},
        after: { id: 100, memberId: 1, relatedId: 99, relationType: 'child', attrs: {} },
      }])],
    )

    expect(applied).toEqual([])
    expect(skipped).toHaveLength(1)
  })

  it('空输入不报错', () => {
    const { graph, applied, skipped } = materializeGraph(graphOf(), [])
    expect(graph.members).toEqual([])
    expect(applied).toEqual([])
    expect(skipped).toEqual([])
  })

  it('不修改传入的图（快照可复用）', () => {
    const base = graphOf([member(1, '甲')])
    materializeGraph(base, [sub('s1', '2026-12-16T10:00:00Z', [addItem('i1', 9, '新人')])])
    expect(base.members).toHaveLength(1)
  })
})
