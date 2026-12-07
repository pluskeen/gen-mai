import { describe, expect, it } from 'vitest'
import { RelationType } from '../../src/config/relationTypes'
import { computeKinshipTitles } from '../../src/composables/useKinshipTitles'

const m = (id, name, gender, birthDate = null) => ({ id, name, gender, birthDate })
const rel = (id, memberId, relatedId, relationType, attrs) => ({
  id,
  memberId,
  relatedId,
  relationType,
  ...(attrs ? { attrs } : {}),
})

const members = [
  m('me', '张三', 'male'),
  m('f', '张父', 'male'),
  m('s', '张小宝', 'male'),
]
const relationships = [
  rel('r1', 'f', 'me', RelationType.CHILD),
  rel('r2', 'me', 's', RelationType.CHILD),
]

describe('computeKinshipTitles', () => {
  it('按 chunkSize 分块增量产出，最终覆盖全部成员', async () => {
    const chunks = []
    await computeKinshipTitles({
      currentMemberId: 'me',
      members,
      relationships,
      mode: 'default',
      chunkSize: 1,
      onChunk: (partial) => chunks.push(partial.size),
    })
    expect(chunks).toEqual([1, 2, 3])
    expect(chunks.at(-1)).toBe(members.length)
  })

  it('调用前已取消：不产出任何结果', async () => {
    const controller = new AbortController()
    controller.abort()
    const onChunk = () => {
      throw new Error('不应被调用')
    }
    await computeKinshipTitles({
      currentMemberId: 'me',
      members,
      relationships,
      mode: 'default',
      signal: controller.signal,
      onChunk,
    })
  })

  it('计算中途取消：后续分块不再产出', async () => {
    const controller = new AbortController()
    let calls = 0
    await computeKinshipTitles({
      currentMemberId: 'me',
      members,
      relationships,
      mode: 'default',
      chunkSize: 1,
      signal: controller.signal,
      onChunk: () => {
        calls++
        if (calls === 1) controller.abort()
      },
    })
    expect(calls).toBe(1)
  })
})
