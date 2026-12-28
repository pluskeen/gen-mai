/**
 * 导出文件的浏览器下载工具。
 * 海报与世系图统一走 Blob + ObjectURL，避免把整张位图编码成 dataURL 常驻内存。
 */

/**
 * 把 Canvas 编码成 PNG Blob。
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<Blob>}
 */
export function canvasToPngBlob(canvas) {
  if (!canvas || typeof canvas.toBlob !== 'function') {
    return Promise.reject(new Error('导出画布不可用'))
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('PNG 编码失败'))
    }, 'image/png')
  })
}

/**
 * 触发浏览器下载并在触发后释放 ObjectURL。
 * @param {Blob} blob
 * @param {string} fileName
 */
export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  // 等浏览器取走链接后再释放，避免部分浏览器下载被取消
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
