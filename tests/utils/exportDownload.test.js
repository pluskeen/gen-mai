import { afterEach, describe, expect, it, vi } from 'vitest'
import { canvasToPngBlob, downloadBlob } from '../../src/utils/exportDownload.js'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  delete globalThis.document
  delete globalThis.URL.createObjectURL
  delete globalThis.URL.revokeObjectURL
})

describe('exportDownload', () => {
  it('canvasToPngBlob 把 Canvas 编码为 PNG Blob', async () => {
    const blob = new Blob(['png'])
    const canvas = { toBlob: vi.fn((cb, type) => cb(type === 'image/png' ? blob : null)) }
    await expect(canvasToPngBlob(canvas)).resolves.toBe(blob)
  })

  it('canvasToPngBlob 在编码失败时拒绝', async () => {
    const canvas = { toBlob: vi.fn((cb) => cb(null)) }
    await expect(canvasToPngBlob(canvas)).rejects.toThrow('PNG 编码失败')
    await expect(canvasToPngBlob(null)).rejects.toThrow('导出画布不可用')
  })

  it('downloadBlob 用 ObjectURL 触发下载并在异步释放', () => {
    vi.useFakeTimers()
    const anchor = { href: '', download: '', click: vi.fn() }
    globalThis.document = { createElement: vi.fn(() => anchor) }
    URL.createObjectURL = vi.fn(() => 'blob:mock')
    URL.revokeObjectURL = vi.fn()

    downloadBlob(new Blob(['x']), 'a.png')

    expect(anchor.href).toBe('blob:mock')
    expect(anchor.download).toBe('a.png')
    expect(anchor.click).toHaveBeenCalledTimes(1)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock')
  })
})
