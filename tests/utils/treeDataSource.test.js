import { describe, expect, it } from 'vitest'
import { resolveExportGraph, readStoredTreeGraph } from '../../src/utils/treeDataSource.js'

const TREE_ID = 'tree_1'

function makeStorage(map) {
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null
    },
  }
}

describe('treeDataSource · 取数口径', () => {
  it('已装载且非预览态时读内存，含未落盘编辑', () => {
    const storage = makeStorage({ [`zu_pu_tree_${TREE_ID}`]: JSON.stringify({ members: [{ id: 1 }], relationships: [] }) })
    const graph = resolveExportGraph({
      treeId: TREE_ID,
      loadedTreeId: TREE_ID,
      memoryMembers: [{ id: 1 }, { id: 2 }],
      memoryRelationships: [{ id: 10 }],
      storage,
    })
    expect(graph.members.map((m) => m.id)).toEqual([1, 2])
    expect(graph.relationships).toEqual([{ id: 10 }])
  })

  it('内存装载的是别的树时读落盘副本', () => {
    const storage = makeStorage({ [`zu_pu_tree_${TREE_ID}`]: JSON.stringify({ members: [{ id: 1 }], relationships: [] }) })
    const graph = resolveExportGraph({
      treeId: TREE_ID,
      loadedTreeId: 'tree_other',
      memoryMembers: [{ id: 9 }],
      storage,
    })
    expect(graph.members.map((m) => m.id)).toEqual([1])
  })

  it('变更预览态回退到落盘正式副本，避免导出未落盘预览图', () => {
    const storage = makeStorage({
      [`zu_pu_tree_${TREE_ID}`]: JSON.stringify({ members: [{ id: 1 }], relationships: [{ id: 2 }] }),
    })
    const graph = resolveExportGraph({
      treeId: TREE_ID,
      loadedTreeId: TREE_ID,
      memoryMembers: [{ id: 9 }, { id: 10 }],
      previewing: true,
      storage,
    })
    expect(graph.members.map((m) => m.id)).toEqual([1])
    expect(graph.relationships).toEqual([{ id: 2 }])
  })

  it('缺失或损坏的落盘数据按空树处理', () => {
    expect(readStoredTreeGraph(TREE_ID, makeStorage({}))).toEqual({ members: [], relationships: [] })
    expect(readStoredTreeGraph(TREE_ID, makeStorage({ [`zu_pu_tree_${TREE_ID}`]: '{bad' }))).toEqual({ members: [], relationships: [] })
    expect(resolveExportGraph({})).toEqual({ members: [], relationships: [] })
  })
})
