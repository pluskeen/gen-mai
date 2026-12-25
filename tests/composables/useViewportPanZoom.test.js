import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useViewportPanZoom } from '../../src/composables/useViewportPanZoom.js'

/**
 * 平移合帧：mousemove 密度可以远高于刷新率（高刷屏 + 高回报率鼠标，
 * 一帧能收到十几条）。逐条写 pan 会让整棵树在同一帧里被重排多次，
 * 所以这里只记最新坐标，每个动画帧最多落一次。
 *
 * 环境是 node：自己实现 rAF 队列，手动驱动帧。
 */
let frames = []

beforeEach(() => {
  frames = []
  globalThis.requestAnimationFrame = (cb) => {
    frames.push(cb)
    return frames.length
  }
  globalThis.cancelAnimationFrame = (id) => {
    frames[id - 1] = null
  }
})

afterEach(() => {
  delete globalThis.requestAnimationFrame
  delete globalThis.cancelAnimationFrame
})

function runFrame() {
  const pending = frames
  frames = []
  for (const cb of pending) cb?.()
}

describe('useViewportPanZoom 平移合帧', () => {
  it('同一帧内多次 mousemove 只写一次 pan，取最后一个坐标', () => {
    const { panStyle, onPanStart, onPanMove } = useViewportPanZoom()
    onPanStart({ button: 0, clientX: 0, clientY: 0 })

    onPanMove({ clientX: 10, clientY: 5 })
    onPanMove({ clientX: 30, clientY: 15 })
    onPanMove({ clientX: 42, clientY: 21 })

    // 帧未到：还不该写 translate
    expect(panStyle.value.transform).toBe('translate(0px, 0px)')

    runFrame()

    expect(panStyle.value.transform).toBe('translate(42px, 21px)')
  })

  it('松手时补齐最后一帧，不吞掉收尾位移', () => {
    const { panStyle, onPanStart, onPanMove, onPanEnd } = useViewportPanZoom()
    onPanStart({ button: 0, clientX: 0, clientY: 0 })
    onPanMove({ clientX: 20, clientY: 0 })
    runFrame()
    expect(panStyle.value.transform).toBe('translate(20px, 0px)')

    // 松手前最后一次移动还在队列里，没有机会出帧
    onPanMove({ clientX: 55, clientY: 8 })
    onPanEnd()

    expect(panStyle.value.transform).toBe('translate(55px, 8px)')
  })

  it('拖动状态与 body 标记同步，松手后清除', () => {
    const { isPanning, onPanStart, onPanEnd } = useViewportPanZoom()
    // node 环境没有 document：给个最小替身，验证标记的增删
    const classes = new Set()
    globalThis.document = {
      body: {
        classList: {
          toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
          remove: (name) => classes.delete(name),
        },
      },
    }

    onPanStart({ button: 0, clientX: 0, clientY: 0 })
    expect(isPanning.value).toBe(true)
    expect(classes.has('gm-panning')).toBe(true)

    onPanEnd()
    expect(isPanning.value).toBe(false)
    expect(classes.has('gm-panning')).toBe(false)

    delete globalThis.document
  })
})
