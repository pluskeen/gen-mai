import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startStatusPoll } from '../../src/utils/statusPoll.js'

describe('statusPoll · 可见时轮询', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('可见时按间隔触发，隐藏后暂停', () => {
    const onTick = vi.fn()
    let hidden = false
    const listeners = new Map()
    const stop = startStatusPoll({
      intervalMs: 1000,
      onTick,
      isHidden: () => hidden,
      addListener: (type, fn) => listeners.set(type, fn),
      removeListener: (type) => listeners.delete(type),
    })

    vi.advanceTimersByTime(1000)
    expect(onTick).toHaveBeenCalledTimes(1)

    hidden = true
    listeners.get('visibilitychange')()
    vi.advanceTimersByTime(3000)
    expect(onTick).toHaveBeenCalledTimes(1)

    stop()
  })

  it('回到前台立刻补一次，再继续按间隔触发', () => {
    const onTick = vi.fn()
    let hidden = true
    const listeners = new Map()
    const stop = startStatusPoll({
      intervalMs: 1000,
      onTick,
      isHidden: () => hidden,
      addListener: (type, fn) => listeners.set(type, fn),
      removeListener: (type) => listeners.delete(type),
    })

    vi.advanceTimersByTime(2000)
    expect(onTick).not.toHaveBeenCalled()

    hidden = false
    listeners.get('visibilitychange')()
    expect(onTick).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1000)
    expect(onTick).toHaveBeenCalledTimes(2)

    stop()
    vi.advanceTimersByTime(2000)
    expect(onTick).toHaveBeenCalledTimes(2)
  })
})
