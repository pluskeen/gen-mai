import { describe, expect, it } from 'vitest'
import { RelationType } from '../../src/config/relationTypes.js'
import { listParentIds, siblingsLeftParentless, syncSiblingOntoParents } from '../../src/domain/siblingTreeLink.js'

function memberMapOf(members) {
  return new Map(members.map(m => [m.id, m]))
}

describe('siblingTreeLink', () => {
  it('listParentIds 兼容两种亲子落库方向', () => {
    const members = [
      { id: 'me', name: '我', gender: 'male' },
      { id: 'f', name: '父', gender: 'male' },
      { id: 'mo', name: '母', gender: 'female' },
    ]
    const relationships = [
      { id: 1, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD },
      { id: 2, memberId: 'mo', relatedId: 'me', relationType: RelationType.CHILD },
    ]
    expect(listParentIds('me', relationships, memberMapOf(members)).sort()).toEqual(['f', 'mo'])
  })

  it('syncSiblingOntoParents 把弟弟挂到哥哥已有父母下', () => {
    const members = [
      { id: 'me', name: '我', gender: 'male' },
      { id: 'bro', name: '弟', gender: 'male' },
      { id: 'f', name: '父', gender: 'male' },
      { id: 'mo', name: '母', gender: 'female' },
    ]
    const relationships = [
      { id: 1, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD },
      { id: 2, memberId: 'mo', relatedId: 'me', relationType: RelationType.CHILD },
      { id: 3, memberId: 'me', relatedId: 'bro', relationType: RelationType.SIBLING, attrs: { elderId: 'me' } },
    ]
    const added = []
    const n = syncSiblingOntoParents('me', 'bro', {
      relationships,
      memberMap: memberMapOf(members),
      addParentChild: (parentId, childId, relationType) => {
        added.push({ parentId, childId, relationType })
        relationships.push({
          id: relationships.length + 10,
          memberId: parentId,
          relatedId: childId,
          relationType,
        })
      },
    })
    expect(n).toBe(2)
    expect(added).toEqual([
      { parentId: 'f', childId: 'bro', relationType: RelationType.CHILD },
      { parentId: 'mo', childId: 'bro', relationType: RelationType.CHILD },
    ])
  })

  it('仅有父→子时也会挂到存续配偶（母亲）', () => {
    const members = [
      { id: 'me', name: '我', gender: 'male' },
      { id: 'bro', name: '弟', gender: 'male' },
      { id: 'f', name: '父', gender: 'male' },
      { id: 'mo', name: '母', gender: 'female' },
    ]
    const relationships = [
      { id: 1, memberId: 'f', relatedId: 'mo', relationType: RelationType.SPOUSE },
      { id: 2, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD },
      { id: 3, memberId: 'me', relatedId: 'bro', relationType: RelationType.SIBLING, attrs: { elderId: 'me' } },
    ]
    const added = []
    syncSiblingOntoParents('me', 'bro', {
      relationships,
      memberMap: memberMapOf(members),
      addParentChild: (parentId, childId, relationType) => {
        added.push({ parentId, childId, relationType })
        relationships.push({
          id: relationships.length + 10,
          memberId: parentId,
          relatedId: childId,
          relationType,
        })
      },
    })
    expect(added).toEqual([
      { parentId: 'f', childId: 'bro', relationType: RelationType.CHILD },
      { parentId: 'mo', childId: 'bro', relationType: RelationType.CHILD },
    ])
  })

  it('哥哥的亲子边已标注外来另一方时：沿用 otherParentId，外来方不写镜像边', () => {
    const members = [
      { id: 'me', name: '我', gender: 'male' },
      { id: 'sis', name: '妹', gender: 'female' },
      { id: 'f', name: '父', gender: 'male' },
      { id: 'w1', name: '妻一', gender: 'female', isSpouseMember: true },
      { id: 'w2', name: '妻二', gender: 'female', isSpouseMember: true },
    ]
    const relationships = [
      { id: 1, memberId: 'f', relatedId: 'w1', relationType: RelationType.SPOUSE },
      { id: 2, memberId: 'f', relatedId: 'w2', relationType: RelationType.SPOUSE },
      { id: 3, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD, attrs: { otherParentId: 'w1' } },
      { id: 4, memberId: 'me', relatedId: 'sis', relationType: RelationType.SIBLING, attrs: { elderId: 'me' } },
    ]
    const added = []
    const n = syncSiblingOntoParents('me', 'sis', {
      relationships,
      memberMap: memberMapOf(members),
      addParentChild: (parentId, childId, relationType, attrs) => {
        added.push({ parentId, childId, relationType, attrs })
        relationships.push({ id: relationships.length + 10, memberId: parentId, relatedId: childId, relationType, attrs })
      },
    })
    expect(n).toBe(1)
    expect(added).toEqual([
      { parentId: 'f', childId: 'sis', relationType: RelationType.CHILD, attrs: { otherParentId: 'w1' } },
    ])
  })

  it('另一方为本族成员且尚无亲子边时，补写带 otherParentId 的镜像边', () => {
    const members = [
      { id: 'me', name: '我', gender: 'male' },
      { id: 'bro', name: '弟', gender: 'male' },
      { id: 'f', name: '父', gender: 'male' },
      { id: 'mo', name: '母', gender: 'female' },
    ]
    const relationships = [
      { id: 1, memberId: 'f', relatedId: 'mo', relationType: RelationType.SPOUSE },
      { id: 2, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD, attrs: { otherParentId: 'mo' } },
      { id: 3, memberId: 'me', relatedId: 'bro', relationType: RelationType.SIBLING, attrs: { elderId: 'me' } },
    ]
    const added = []
    syncSiblingOntoParents('me', 'bro', {
      relationships,
      memberMap: memberMapOf(members),
      addParentChild: (parentId, childId, relationType, attrs) => {
        added.push({ parentId, childId, relationType, attrs })
        relationships.push({ id: relationships.length + 10, memberId: parentId, relatedId: childId, relationType, attrs })
      },
    })
    expect(added).toEqual([
      { parentId: 'f', childId: 'bro', relationType: RelationType.CHILD, attrs: { otherParentId: 'mo' } },
      { parentId: 'mo', childId: 'bro', relationType: RelationType.CHILD, attrs: { otherParentId: 'f' } },
    ])
  })

  it('哥哥另一方明确不详时：只挂父亲且 otherParentId 为 null，不扩展到配偶', () => {
    const members = [
      { id: 'me', name: '我', gender: 'male' },
      { id: 'bro', name: '弟', gender: 'male' },
      { id: 'f', name: '父', gender: 'male' },
      { id: 'w1', name: '妻一', gender: 'female', isSpouseMember: true },
    ]
    const relationships = [
      { id: 1, memberId: 'f', relatedId: 'w1', relationType: RelationType.SPOUSE },
      { id: 2, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD, attrs: { otherParentId: null } },
      { id: 3, memberId: 'me', relatedId: 'bro', relationType: RelationType.SIBLING, attrs: { elderId: 'me' } },
    ]
    const added = []
    syncSiblingOntoParents('me', 'bro', {
      relationships,
      memberMap: memberMapOf(members),
      addParentChild: (parentId, childId, relationType, attrs) => {
        added.push({ parentId, childId, relationType, attrs })
        relationships.push({ id: relationships.length + 10, memberId: parentId, relatedId: childId, relationType, attrs })
      },
    })
    expect(added).toEqual([
      { parentId: 'f', childId: 'bro', relationType: RelationType.CHILD, attrs: { otherParentId: null } },
    ])
  })

  it('双方都无父母时不同步', () => {
    const members = [
      { id: 'a', name: '甲', gender: 'male' },
      { id: 'b', name: '乙', gender: 'male' },
    ]
    const relationships = [
      { id: 1, memberId: 'a', relatedId: 'b', relationType: RelationType.SIBLING, attrs: { elderId: 'a' } },
    ]
    const n = syncSiblingOntoParents('a', 'b', {
      relationships,
      memberMap: memberMapOf(members),
      addParentChild: () => {
        throw new Error('should not add')
      },
    })
    expect(n).toBe(0)
  })

  describe('siblingsLeftParentless（删除父母前的兜底提醒）', () => {
    const sib = { id: 's', memberId: 'me', relatedId: 'sis', relationType: RelationType.SIBLING, attrs: { elderId: 'me' } }

    it('删除唯一的父亲：两个兄妹都会失去父母', () => {
      const relationships = [
        { id: 1, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD },
        { id: 2, memberId: 'f', relatedId: 'sis', relationType: RelationType.CHILD },
        sib,
      ]
      expect(siblingsLeftParentless(['f'], relationships).sort()).toEqual(['me', 'sis'])
    })

    it('另一位父母还在：兄妹仍有父母，不提醒', () => {
      const relationships = [
        { id: 1, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD },
        { id: 2, memberId: 'mo', relatedId: 'me', relationType: RelationType.CHILD },
        { id: 3, memberId: 'f', relatedId: 'sis', relationType: RelationType.CHILD },
        { id: 4, memberId: 'mo', relatedId: 'sis', relationType: RelationType.CHILD },
        sib,
      ]
      expect(siblingsLeftParentless(['f'], relationships)).toEqual([])
    })

    it('失去父母但没有同辈关系的孤子：不在此列', () => {
      const relationships = [{ id: 1, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD }]
      expect(siblingsLeftParentless(['f'], relationships)).toEqual([])
    })

    it('同辈的另一方也被删除时，不算失去父母的兄弟', () => {
      const relationships = [
        { id: 1, memberId: 'f', relatedId: 'me', relationType: RelationType.CHILD },
        { id: 2, memberId: 'f', relatedId: 'sis', relationType: RelationType.CHILD },
        sib,
      ]
      expect(siblingsLeftParentless(['f', 'sis'], relationships)).toEqual([])
    })
  })
})
