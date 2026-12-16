import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useTreeValidation } from '../../src/composables/useTreeValidation.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { useTreeListStore } from '../../src/stores/treeListStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const TREE_ID = 'tree-a'

function seed(treeId, data) {
  localStorage.setItem(`zu_pu_tree_${treeId}`, JSON.stringify(data))
}

function setup(trees = []) {
  setActivePinia(createPinia())
  const treeStore = useTreeStore()
  const treeListStore = useTreeListStore()
  treeListStore.trees = trees
  return { treeStore, treeListStore, ...useTreeValidation() }
}

beforeEach(() => {
  localStorage.clear()
})

describe('useTreeValidation · 取数口径', () => {
  it('树已装载在内存时用内存数据（含尚未落盘的编辑）', () => {
    seed(TREE_ID, { members: [{ id: 1, name: '甲' }], relationships: [] })
    const { treeStore, graphOf } = setup()

    treeStore.loadTree(TREE_ID)
    // 模拟用户编辑后尚未写 localStorage
    treeStore.members.push({ id: 2, name: '乙' })

    expect(graphOf(TREE_ID).members.map(m => m.id)).toEqual([1, 2])
  })

  it('树未装载时读 localStorage 落盘副本（树列表点非激活树）', () => {
    seed(TREE_ID, { members: [{ id: 1, name: '甲' }], relationships: [] })
    const { graphOf } = setup()

    expect(graphOf(TREE_ID).members.map(m => m.id)).toEqual([1])
  })

  it('没有落盘数据时返回空图，不抛异常', () => {
    const { graphOf } = setup()
    expect(graphOf('missing')).toEqual({ members: [], relationships: [] })
    expect(graphOf(null)).toEqual({ members: [], relationships: [] })
  })

  it('落盘内容损坏时降级为空图', () => {
    localStorage.setItem(`zu_pu_tree_${TREE_ID}`, '{ 坏 json')
    const { graphOf } = setup()
    expect(graphOf(TREE_ID).members).toEqual([])
  })
})

describe('useTreeValidation · 校验结果', () => {
  it('空姓名产出 error（N1），邀请入口据此拦截', () => {
    seed(TREE_ID, { members: [{ id: 1, name: '' }], relationships: [] })
    const { validateTree } = setup()

    const result = validateTree(TREE_ID)
    expect(result.errors.map(e => e.code)).toContain('N1')
  })

  it('只有警告时不产生 error（生日缺失 / 孤立成员可以邀请）', () => {
    seed(TREE_ID, { members: [{ id: 1, name: '甲' }], relationships: [] })
    const { validateTree } = setup()

    const result = validateTree(TREE_ID)
    expect(result.errors).toEqual([])
    expect(result.warnings.length).toBeGreaterThan(0)
  })

  it('婚姻制度按被校验的那棵树取，而不是当前激活树', () => {
    seed(TREE_ID, {
      members: [{ id: 1, name: '甲' }, { id: 2, name: '乙' }, { id: 3, name: '丙' }],
      relationships: [
        { id: 'r1', memberId: 1, relatedId: 2, relationType: 'spouse' },
        { id: 'r2', memberId: 1, relatedId: 3, relationType: 'spouse' },
      ],
    })

    // 激活的是另一棵（允许多段并存）的树
    const { treeListStore, validateTree } = setup([
      { id: 'tree-active', name: '另一谱', marriagePolicy: 'plural' },
      { id: TREE_ID, name: '甲谱', marriagePolicy: 'monogamy' },
    ])
    treeListStore.activeTreeId = 'tree-active'

    // 一夫一妻下，同一人两段存续婚姻 → E1
    expect(validateTree(TREE_ID).errors.map(e => e.code)).toContain('E1')
  })

  it('允许多段并存的树不产生 E1', () => {
    seed(TREE_ID, {
      members: [{ id: 1, name: '甲' }, { id: 2, name: '乙' }, { id: 3, name: '丙' }],
      relationships: [
        { id: 'r1', memberId: 1, relatedId: 2, relationType: 'spouse' },
        { id: 'r2', memberId: 1, relatedId: 3, relationType: 'spouse' },
      ],
    })
    const { validateTree } = setup([{ id: TREE_ID, name: '甲谱', marriagePolicy: 'plural' }])

    expect(validateTree(TREE_ID).errors.map(e => e.code)).not.toContain('E1')
  })

  it('旧族谱无 marriagePolicy 字段时按多段并存处理', () => {
    seed(TREE_ID, {
      members: [{ id: 1, name: '甲' }, { id: 2, name: '乙' }, { id: 3, name: '丙' }],
      relationships: [
        { id: 'r1', memberId: 1, relatedId: 2, relationType: 'spouse' },
        { id: 'r2', memberId: 1, relatedId: 3, relationType: 'spouse' },
      ],
    })
    const { validateTree } = setup([{ id: TREE_ID, name: '旧谱' }])

    expect(validateTree(TREE_ID).errors.map(e => e.code)).not.toContain('E1')
  })
})
