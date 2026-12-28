/**
 * 导出文件名：{安全名称}_{导出类型}[_p页码]_{yyyyMMdd_HHmmss}.{ext}
 * 海报与世系图导出共用，单页与分页导出都走这里；数据备份仍沿用
 * treeDataExportService 的「族谱备份_日期.json」命名，不经过本工具。
 */

const ILLEGAL_FILENAME_CHARS = /[\\/:*?"<>|]/g

/**
 * 转义文件名片段：非法字符替换为下划线，合并连续下划线，超长截断。
 * @param {string} str
 * @param {number} maxLen
 */
export function sanitizeFileNamePart(str, maxLen = 20) {
  const safe = (str ?? '')
    .replace(ILLEGAL_FILENAME_CHARS, '_')
    .replace(/_+/g, '_')
    .trim()
  if (safe.length <= maxLen) return safe || '未命名'
  return safe.slice(0, maxLen) + '…'
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function formatTimestamp(date) {
  return (
    date.getFullYear() +
    pad2(date.getMonth() + 1) +
    pad2(date.getDate()) +
    '_' +
    pad2(date.getHours()) +
    pad2(date.getMinutes()) +
    pad2(date.getSeconds())
  )
}

/**
 * 生成导出文件名。
 * @param {string} treeName - 谱名，会做非法字符转义与截断
 * @param {string} exportType - 导出类型，如「海报」「世系图」（数据备份不走本函数）
 * @param {string} [ext]
 * @param {Date} [date]
 * @param {{ page?: number, pages?: number }} [paging] - 分页导出时带上页码；页码补零到总页数位数（缺 pages 时补到 2 位），便于按名称排序
 * @returns {string}
 */
export function buildExportFileName(
  treeName,
  exportType,
  ext = 'png',
  date = new Date(),
  paging = null,
) {
  const page = Number(paging?.page)
  const pages = Number(paging?.pages)
  let pagePart = ''
  if (Number.isInteger(page) && page > 0) {
    const width = Number.isInteger(pages) && pages > 0 ? String(pages).length : 2
    pagePart = `_p${String(page).padStart(width, '0')}`
  }
  return `${sanitizeFileNamePart(treeName)}_${exportType}${pagePart}_${formatTimestamp(date)}.${ext}`
}
