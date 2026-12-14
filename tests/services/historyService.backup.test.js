import { beforeEach, describe, expect, it } from 'vitest'
import {
  backupBeforeOverwrite,
  getSnapshots,
  localDataSummary,
  pauseHistory,
  resetHistoryPauseForTests,
  resumeHistory,
  clearHistory,
} from '../../src/services/historyService.js'
import { installLocalStorageMock } from '../helpers/localStorageMock.js'

installLocalStorageMock()

const TREE = 'tree_t1'

function seedLocal(members, relationships = []) {
  localStorage.setItem(`zu_pu_tree_${TREE}`, JSON.stringify({
    members,
    relationships,
    titleAliases: {},
  }))
}

describe('historyService.backupBeforeOverwrite（拉取云端前的本地兜底）', () => {
  beforeEach(() => {
    localStorage.clear()
    clearHistory(TREE)
    resetHistoryPauseForTests()
  })

  it('本地有数据且与云端不同时，写入一条可恢复的历史快照', () => {
    const members = [{ id: 1, name: '张老根' }, { id: 2, name: '刘氏' }]
    const relationships = [{ id: 10, memberId: 1, relatedId: 2, relationType: 'spouse' }]
    seedLocal(members, relationships)

    // 云端只有 1 人 —— 正是「39 人被覆盖成 1 人」那类事故
    const res = backupBeforeOverwrite(TREE, { members: [{ id: 1, name: '张老根' }], relationships: [] })

    expect(res).toMatchObject({ backedUp: true, members: 2, relationships: 1 })
    const snaps = getSnapshots(TREE)
    expect(snaps).toHaveLength(1)
    expect(snaps[0].desc).toBe('拉取云端前的本地备份')
    // 恢复出来的就是被覆盖前的完整本地数据
    expect(snaps[0].members).toEqual(members)
    expect(snaps[0].relationships).toEqual(relationships)
  })

  it('本地为空时不写快照，避免污染历史栈', () => {
    const res = backupBeforeOverwrite(TREE, { members: [{ id: 1 }], relationships: [] })
    expect(res.backedUp).toBe(false)
    expect(getSnapshots(TREE)).toHaveLength(0)
  })

  it('本地与云端内容完全一致时不写快照', () => {
    const members = [{ id: 1, name: 'A' }]
    seedLocal(members, [])
    const res = backupBeforeOverwrite(TREE, { members, relationships: [] })
    expect(res.backedUp).toBe(false)
    expect(getSnapshots(TREE)).toHaveLength(0)
  })

  it('历史处于暂停状态（恢复历史/试跑）时仍然强制备份', () => {
    seedLocal([{ id: 1, name: 'A' }, { id: 2, name: 'B' }], [])
    pauseHistory()
    try {
      const res = backupBeforeOverwrite(TREE, { members: [], relationships: [] })
      expect(res.backedUp).toBe(true)
      expect(getSnapshots(TREE)).toHaveLength(1)
      expect(getSnapshots(TREE)[0].members).toHaveLength(2)
    } finally {
      resumeHistory()
    }
  })

  it('localStorage 内容损坏时不抛错，只是不备份', () => {
    localStorage.setItem(`zu_pu_tree_${TREE}`, '{not json')
    expect(() => backupBeforeOverwrite(TREE, { members: [], relationships: [] })).not.toThrow()
    expect(localDataSummary(TREE)).toEqual({ members: 0, relationships: 0 })
  })

  it('localDataSummary 给出冲突提示要用的本地数据量', () => {
    seedLocal([{ id: 1 }, { id: 2 }, { id: 3 }], [{ id: 9 }])
    expect(localDataSummary(TREE)).toEqual({ members: 3, relationships: 1 })
  })
})
