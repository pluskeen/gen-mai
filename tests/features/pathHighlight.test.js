import { describe, expect, it } from 'vitest'
import { RelationType } from '../../src/config/relationTypes'
import { findHighlightedPath } from '../../src/diagram/edges/pathHighlight'

const m = (id, name) => ({ id, name })
const rel = (id, memberId, relatedId, relationType, attrs) => ({
  id,
  memberId,
  relatedId,
  relationType,
  ...(attrs ? { attrs } : {}),
})
const unit = (id, cardIds) => ({ id, cards: cardIds.map((cid) => ({ id: cid })) })

describe('findHighlightedPath', () => {
  const members = [m('dad', '张父'), m('me', '张三'), m('spouse', '李四'), m('stranger', '陌生人')]

  const relationships = [
    // 张父是张三的父亲：亲子边 memberId=父母，relatedId=子女
    rel('r1', 'dad', 'me', RelationType.CHILD),
  ]

  const layoutUnits = [
    unit('dad', ['dad']),
    unit('me', ['me', 'spouse']), // 张三与李四同一家庭单元
    unit('stranger', ['stranger']), // 孤立单元，未与任何人建立关系
  ]

  it('同一单元内 hover 配偶：无跨代连线，双方入路径供婚姻短线高亮', () => {
    const result = findHighlightedPath({
      layoutUnits,
      relationships,
      members,
      currentMemberId: 'me',
      hoveredMemberId: 'spouse',
    })
    expect(result.edgeKeys.size).toBe(0)
    // 含本人+配偶：婚姻短线 is-path 依赖双方都在 pathMemberIds；
    // 卡片高亮由 UI 侧 !isCurrent 过滤，只强调配偶卡
    expect(result.pathMemberIds).toEqual(new Set(['me', 'spouse']))
  })

  it('hover 自己：返回 null', () => {
    const result = findHighlightedPath({
      layoutUnits,
      relationships,
      members,
      currentMemberId: 'me',
      hoveredMemberId: 'me',
    })
    expect(result).toBeNull()
  })

  it('跨单元路径：返回连线高亮与路径节点', () => {
    const result = findHighlightedPath({
      layoutUnits,
      relationships,
      members,
      currentMemberId: 'me',
      hoveredMemberId: 'dad',
    })
    expect(result.edgeKeys.has('me->dad')).toBe(true)
    expect(result.edgeKeys.has('dad->me')).toBe(true)
    expect(result.pathMemberIds).toEqual(new Set(['me', 'dad']))
    expect(result.pathNames).toEqual(['张三', '张父'])
  })

  it('无可达路径：返回 null', () => {
    const result = findHighlightedPath({
      layoutUnits,
      relationships,
      members,
      currentMemberId: 'me',
      hoveredMemberId: 'stranger',
    })
    expect(result).toBeNull()
  })

  it('缺少 currentMemberId 或 hoveredMemberId：返回 null', () => {
    expect(
      findHighlightedPath({ layoutUnits, relationships, members, currentMemberId: null, hoveredMemberId: 'dad' }),
    ).toBeNull()
    expect(
      findHighlightedPath({ layoutUnits, relationships, members, currentMemberId: 'me', hoveredMemberId: null }),
    ).toBeNull()
  })
})
