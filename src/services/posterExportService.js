/**
 * 族谱海报导出：DOM 截图 + Canvas 合成（标题/水印）+ 下载。
 * JSON 数据导入导出见 treeDataExportService。
 */

import { stripPersonalView, stripSensitiveTags } from '../utils/posterPrivacy'
import html2canvas from 'html2canvas-pro'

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
 * 生成导出文件名：{安全树名}_{导出类型}_{yyyyMMdd_HHmmss}.{ext}
 */
export function buildExportFileName(treeName, exportType, ext = 'png', date = new Date()) {
  return `${sanitizeFileNamePart(treeName)}_${exportType}_${formatTimestamp(date)}.${ext}`
}

const POSTER_EXPORT_SCALE = 3

function canvasSizeFits(width, height) {
  const canvas = document.createElement('canvas')
  const w = Math.max(1, Math.floor(width))
  const h = Math.max(1, Math.floor(height))
  canvas.width = w
  canvas.height = h
  return canvas.width === w && canvas.height === h
}

/** 默认超清；仅在超出浏览器画布上限时逐级下调，避免导出直接失败。 */
export function resolvePosterScale(width, height, preferred = POSTER_EXPORT_SCALE) {
  for (let scale = preferred; scale >= 1; scale -= 1) {
    const canvasW = width * scale
    const canvasH = (height + BASE_HEADER_HEIGHT + BASE_FOOTER_HEIGHT) * scale
    if (canvasSizeFits(canvasW, canvasH)) return scale
  }
  return 1
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/**
 * 替换克隆 DOM 里的头像图片为姓名首字，用于"隐藏头像"导出选项。
 * 只操作 html2canvas onclone 传入的克隆节点，不触碰真实页面 DOM。
 */
function replaceAvatarsWithInitials(clonedRoot) {
  clonedRoot.querySelectorAll('.ft-avatar-img').forEach(img => {
    const span = document.createElement('span')
    span.className = 'ft-avatar-text'
    span.textContent = (img.alt || '').charAt(0)
    img.replaceWith(span)
  })
}

function normalizePosterClone(clonedRoot) {
  clonedRoot.querySelectorAll('.ft-card').forEach(card => {
    card.classList.remove('is-selected', 'is-path-node', 'is-tilting')
    card.removeAttribute('data-tooltip')
  })
  clonedRoot.querySelectorAll('.ft-card-face').forEach(face => {
    // 去掉 hover 倾斜残留的 3D transform，避免截图像被掀起
    face.style.transform = 'none'
    face.style.willChange = 'auto'
  })
  clonedRoot.querySelectorAll('.ft-select-check').forEach(node => node.remove())
}

const BASE_HEADER_TEXT_SIZE = 16
const BASE_HEADER_LINE_HEIGHT = 18
const BASE_HEADER_HEIGHT = 160
const BASE_FOOTER_HEIGHT = 60
const BASE_PADDING_X = 40
const BASE_TITLE_Y = 60

/**
 * 合成最终海报画布：标题/树名/日期/成员统计 + 族谱主图 + 版本信息 + 居中水印。
 */
async function composePosterCanvas({ treeCanvas, treeName, memberCount, generatedAt, scale = 1 }) {
  const layoutScale = Math.max(scale || 1, 1)
  const headerTextSize = BASE_HEADER_TEXT_SIZE * layoutScale
  const headerLineHeight = BASE_HEADER_LINE_HEIGHT * layoutScale
  const headerHeight = BASE_HEADER_HEIGHT * layoutScale
  const footerHeight = BASE_FOOTER_HEIGHT * layoutScale
  const paddingX = BASE_PADDING_X * layoutScale
  const titleY = BASE_TITLE_Y * layoutScale

  const width = treeCanvas.width
  const height = treeCanvas.height + headerHeight + footerHeight

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  ctx.fillStyle = '#1f1f1f'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `bold ${headerTextSize}px sans-serif`
  ctx.fillText(treeName || '族谱', paddingX, titleY)

  ctx.font = `${headerTextSize}px sans-serif`
  ctx.fillStyle = '#555555'
  const dateStr = generatedAt.toLocaleString('zh-CN')
  ctx.fillText(`生成时间：${dateStr}`, paddingX, titleY + headerLineHeight)
  ctx.fillText(`成员数：${memberCount}`, paddingX, titleY + headerLineHeight * 2)

  ctx.drawImage(treeCanvas, 0, headerHeight)

  return canvas
}

function triggerDownload(canvas, fileName) {
  const dataUrl = canvas.toDataURL('image/png')
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = fileName
  a.click()
}

/**
 * 导出族谱海报 PNG。
 * @param {object} opts
 * @param {HTMLElement} opts.targetEl - FamilyTree.vue getExportTarget() 返回的未受 pan/zoom 影响的内容节点
 * @param {number} opts.width
 * @param {number} opts.height
 * @param {number} [opts.scale] - 导出倍率，默认 3（超清）
 * @param {string} opts.treeName
 * @param {number} opts.memberCount
 * @param {Date} opts.generatedAt
 * @param {boolean} opts.hideAvatars - 是否隐藏头像（默认不隐藏，见需求文档 10.2）
 * @param {boolean} opts.includeSensitiveTags - 是否保留非婚生等敏感标签（默认剔除）
 */
export async function exportPosterPng({
  targetEl,
  width,
  height,
  scale = POSTER_EXPORT_SCALE,
  treeName,
  memberCount,
  generatedAt = new Date(),
  hideAvatars = false,
  includeSensitiveTags = false,
}) {
  if (!targetEl) throw new Error('导出目标节点不存在')

  const exportScale = resolvePosterScale(width, height, scale)

  const treeCanvas = await html2canvas(targetEl, {
    scale: exportScale,
    width,
    height,
    backgroundColor: '#ffffff',
    imageSmoothingQuality: 'high',
    onclone: (clonedDoc, clonedRoot) => {
      clonedRoot.style.zoom = '1'
      normalizePosterClone(clonedRoot)
      // 海报是给全族人看的通用图：不导「本人」标记，也不导称谓
      stripPersonalView(clonedRoot)
      if (!includeSensitiveTags) stripSensitiveTags(clonedRoot)
      if (hideAvatars) {
        replaceAvatarsWithInitials(clonedRoot)
      }
    },
  })

  const posterCanvas = await composePosterCanvas({
    treeCanvas,
    treeName,
    memberCount,
    generatedAt,
    scale: exportScale,
  })

  const fileName = buildExportFileName(treeName, '海报', 'png', generatedAt)
  triggerDownload(posterCanvas, fileName)

  return { fileName, width: posterCanvas.width, height: posterCanvas.height }
}
