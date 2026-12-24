import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

/**
 * 历史快照恢复是「整树覆盖本机」的路径之一。
 *
 * 若恢复后不清本机已处理清单，会出现：
 *   接受 → 恢复历史（内容被撤回）→ 同步 → 包被标 accepted，
 * 而正式版里并没有那些内容，破坏「accepted ⟺ 内容已在正式版里」。
 *
 * 清盘与「通知抽屉重读」绑在 changeReviewStore.dropLocalDecisions 里，
 * 所以这里直接用真 store 断言两件事都发生了。
 */
import { restoreSnapshotForTree } from '../../src/services/historyService.js'
import { addAcceptedSubmissions, getAcceptedSubmissions } from '../../src/services/localReviewDecisions.js'
import { useChangeReviewStore } from '../../src/stores/changeReviewStore.js'
import { useTreeStore } from '../../src/stores/treeStore.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const TREE_ID = 'tree_hist_1'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

describe('restoreSnapshotForTree · 整树回滚', () => {
  it('回滚后内存是快照内容，且本机已处理清单被清空并通知抽屉重读', () => {
    const tree = useTreeStore()
    tree.loadTree(TREE_ID)
    tree.members.push({ id: 1, name: '甲' })
    tree.saveTree(TREE_ID)

    addAcceptedSubmissions(TREE_ID, ['sub-a'])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual(['sub-a'])

    const review = useChangeReviewStore()
    const seqBefore = review.localDecisionsSeq
    restoreSnapshotForTree(tree, review, TREE_ID, {
      members: [],
      relationships: [],
      titleAliases: {},
    })

    expect(tree.members).toEqual([])
    expect(getAcceptedSubmissions(TREE_ID)).toEqual([])
    expect(review.localDecisionsSeq).toBe(seqBefore + 1)
  })

  it('恢复本身不入操作历史（撤销不该再产生一条可撤销记录）', () => {
    const tree = useTreeStore()
    tree.loadTree(TREE_ID)
    tree.members.push({ id: 1, name: '甲' })
    tree.saveTree(TREE_ID)

    restoreSnapshotForTree(tree, useChangeReviewStore(), TREE_ID, { members: [], relationships: [], titleAliases: {} })

    expect(localStorage.getItem(`zu_pu_history_${TREE_ID}`)).toBeNull()
  })
})
