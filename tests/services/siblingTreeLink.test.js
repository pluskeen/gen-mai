import { describe, expect, it } from 'vitest'
import { RelationType } from '../../src/config/relationTypes.js'
import { listParentIds, syncSiblingOntoParents } from '../../src/domain/siblingTreeLink.js'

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
      { id: 1, memberId: 'me', relatedId: 'f', relationType: RelationType.FATHER },
      { id: 2, memberId: 'mo', relatedId: 'me', relationType: RelationType.DAUGHTER },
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
      { id: 1, memberId: 'me', relatedId: 'f', relationType: RelationType.FATHER },
      { id: 2, memberId: 'me', relatedId: 'mo', relationType: RelationType.MOTHER },
      { id: 3, memberId: 'me', relatedId: 'bro', relationType: RelationType.YOUNGER_BROTHER },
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
      { parentId: 'f', childId: 'bro', relationType: RelationType.SON },
      { parentId: 'mo', childId: 'bro', relationType: RelationType.SON },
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
      { id: 2, memberId: 'f', relatedId: 'me', relationType: RelationType.SON },
      { id: 3, memberId: 'me', relatedId: 'bro', relationType: RelationType.YOUNGER_BROTHER },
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
      { parentId: 'f', childId: 'bro', relationType: RelationType.SON },
      { parentId: 'mo', childId: 'bro', relationType: RelationType.SON },
    ])
  })

  it('双方都无父母时不同步', () => {
    const members = [
      { id: 'a', name: '甲', gender: 'male' },
      { id: 'b', name: '乙', gender: 'male' },
    ]
    const relationships = [
      { id: 1, memberId: 'a', relatedId: 'b', relationType: RelationType.YOUNGER_BROTHER },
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
})
