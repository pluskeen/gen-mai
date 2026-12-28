/**
 * 海报导出的成品装帧：宣纸底、双线框、题签。
 * 文案与尺寸计算可在无 Canvas 的环境单测；绘制只在浏览器合成时调用。
 */

export const POSTER_PAPER = '#e9dfcc'
export const POSTER_INK = '#3a3832'
export const POSTER_INK_MUTED = '#6f685c'
export const POSTER_FRAME = '#8a7358'
export const POSTER_FRAME_SOFT = 'rgba(122, 98, 68, 0.45)'

export const POSTER_SIDE_PAD = 44
export const POSTER_FOOTER_HEIGHT = 52
export const POSTER_TITLE_BAND = 58
export const POSTER_META_ROW = 22
export const POSTER_HEADER_PAD_TOP = 28
export const POSTER_HEADER_PAD_BOTTOM = 16
export const POSTER_HEADER_HEIGHT =
  POSTER_HEADER_PAD_TOP +
  POSTER_TITLE_BAND +
  POSTER_META_ROW +
  POSTER_HEADER_PAD_BOTTOM

const TITLE_FONT = '"Huiwen Mincho", "Songti SC", "Noto Serif SC", serif'
const BODY_FONT = '"Songti SC", "Noto Serif SC", "Huiwen Mincho", serif'

// 两类导出只识别自身后缀：海报认「谱图」，世系图认「世系图」。
// 交叉名称（如谱名「魏氏谱图」）仍会补上另一类后缀，避免两者重名。
const POSTER_TITLE_SUFFIX = '谱图'
const LINEAGE_TITLE_SUFFIX = '世系图'

function buildExportTitle(treeName, suffix) {
  const name = String(treeName ?? '').trim() || '族谱'
  if (name.endsWith(suffix)) return name
  return `${name} · ${suffix}`
}

/** 海报题签：轻量世系图另占「世系图」这个名字，海报统一叫「谱图」 */
export function buildPosterTitle(treeName) {
  return buildExportTitle(treeName, POSTER_TITLE_SUFFIX)
}

/** 世系图页眉，见 docs/lineage-export.md §4 */
export function buildLineageTitle(treeName) {
  return buildExportTitle(treeName, LINEAGE_TITLE_SUFFIX)
}

export function formatPosterEditDate(date) {
  const d = date instanceof Date ? date : new Date(date)
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

export function measurePosterChrome() {
  return {
    sidePad: POSTER_SIDE_PAD,
    headerHeight: POSTER_HEADER_HEIGHT,
    footerHeight: POSTER_FOOTER_HEIGHT,
  }
}

export function posterUnscaledSize(treeWidth, treeHeight) {
  const chrome = measurePosterChrome()
  return {
    width: treeWidth + chrome.sidePad * 2,
    height: treeHeight + chrome.headerHeight + chrome.footerHeight,
    chrome,
  }
}

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeGrainPattern(ctx, seed = 20261224) {
  const size = 160
  const tile = document.createElement('canvas')
  tile.width = size
  tile.height = size
  const tctx = tile.getContext('2d')
  const image = tctx.createImageData(size, size)
  const rand = mulberry32(seed)
  for (let i = 0; i < image.data.length; i += 4) {
    const n = rand()
    // 只做纸面明暗起伏，避免深色脏点
    const lift = n > 0.5
    const v = lift ? 214 + Math.floor(n * 28) : 168 + Math.floor(n * 24)
    image.data[i] = v
    image.data[i + 1] = v - 6
    image.data[i + 2] = v - 16
    image.data[i + 3] = 18 + Math.floor(n * 22)
  }
  tctx.putImageData(image, 0, 0)
  return ctx.createPattern(tile, 'repeat')
}

export function paintPaperBackground(ctx, width, height) {
  ctx.fillStyle = POSTER_PAPER
  ctx.fillRect(0, 0, width, height)

  const wash = ctx.createRadialGradient(
    width * 0.5,
    height * 0.18,
    Math.min(width, height) * 0.08,
    width * 0.5,
    height * 0.42,
    Math.max(width, height) * 0.72,
  )
  wash.addColorStop(0, 'rgba(255, 248, 234, 0.42)')
  wash.addColorStop(0.55, 'rgba(243, 234, 216, 0.08)')
  wash.addColorStop(1, 'rgba(120, 96, 64, 0.10)')
  ctx.fillStyle = wash
  ctx.fillRect(0, 0, width, height)

  const grain = makeGrainPattern(ctx)
  if (grain) {
    ctx.save()
    ctx.globalAlpha = 0.38
    ctx.fillStyle = grain
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }
}

function drawLeiwenCorner(ctx, originX, originY, dirX, dirY, size, lineWidth) {
  ctx.save()
  ctx.translate(originX, originY)
  ctx.scale(dirX, dirY)
  ctx.strokeStyle = POSTER_FRAME
  ctx.lineWidth = lineWidth
  ctx.lineCap = 'square'
  ctx.lineJoin = 'miter'

  ctx.beginPath()
  ctx.moveTo(0, size)
  ctx.lineTo(0, 0)
  ctx.lineTo(size, 0)
  ctx.stroke()

  const inset = size * 0.28
  ctx.beginPath()
  ctx.moveTo(inset, size * 0.78)
  ctx.lineTo(inset, inset)
  ctx.lineTo(size * 0.78, inset)
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(inset, size * 0.5)
  ctx.lineTo(size * 0.5, size * 0.5)
  ctx.lineTo(size * 0.5, inset)
  ctx.stroke()
  ctx.restore()
}

export function paintPosterFrame(ctx, width, height, scale) {
  const outer = 16 * scale
  const gap = 5 * scale
  const inner = outer + gap
  ctx.save()
  ctx.strokeStyle = POSTER_FRAME
  ctx.lineWidth = Math.max(1, 1.15 * scale)
  ctx.strokeRect(outer, outer, width - outer * 2, height - outer * 2)
  ctx.strokeStyle = 'rgba(122, 98, 68, 0.62)'
  ctx.lineWidth = Math.max(1, 0.9 * scale)
  ctx.strokeRect(inner, inner, width - inner * 2, height - inner * 2)

  const corner = 18 * scale
  const origin = inner + 7 * scale
  const lw = Math.max(1, 1.05 * scale)
  drawLeiwenCorner(ctx, origin, origin, 1, 1, corner, lw)
  drawLeiwenCorner(ctx, width - origin, origin, -1, 1, corner, lw)
  drawLeiwenCorner(ctx, origin, height - origin, 1, -1, corner, lw)
  drawLeiwenCorner(ctx, width - origin, height - origin, -1, -1, corner, lw)
  ctx.restore()
}

function drawTitleStrip(ctx, { width, title, scale }) {
  const y = (POSTER_HEADER_PAD_TOP + 30) * scale
  ctx.save()
  ctx.fillStyle = POSTER_INK
  ctx.font = `${22 * scale}px ${TITLE_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(title, width / 2, y)

  const textW = ctx.measureText(title).width
  const gap = 16 * scale
  const ruleMax = 78 * scale
  const sideRoom = (width - textW) / 2 - 56 * scale
  const ruleW = Math.max(0, Math.min(ruleMax, sideRoom))
  if (ruleW > 12 * scale) {
    const ruleY = y
    ctx.strokeStyle = POSTER_FRAME
    ctx.lineWidth = Math.max(1, 0.9 * scale)
    ctx.beginPath()
    ctx.moveTo(width / 2 - textW / 2 - gap - ruleW, ruleY)
    ctx.lineTo(width / 2 - textW / 2 - gap, ruleY)
    ctx.moveTo(width / 2 + textW / 2 + gap, ruleY)
    ctx.lineTo(width / 2 + textW / 2 + gap + ruleW, ruleY)
    ctx.stroke()
  }

  const bandTop = POSTER_HEADER_PAD_TOP * scale
  const bandBottom = (POSTER_HEADER_PAD_TOP + POSTER_TITLE_BAND - 8) * scale
  ctx.strokeStyle = POSTER_FRAME_SOFT
  ctx.lineWidth = Math.max(1, 0.7 * scale)
  ctx.beginPath()
  ctx.moveTo(52 * scale, bandTop)
  ctx.lineTo(width - 52 * scale, bandTop)
  ctx.moveTo(52 * scale, bandBottom)
  ctx.lineTo(width - 52 * scale, bandBottom)
  ctx.stroke()
  ctx.restore()
}

export async function ensurePosterFonts() {
  if (typeof document === 'undefined' || !document.fonts?.load) return
  try {
    await Promise.all([
      document.fonts.load(`22px "Huiwen Mincho"`),
      document.fonts.load(`12px "Songti SC"`),
      document.fonts.ready,
    ])
  } catch {
    /* 字体未就绪时走系统宋体回退 */
  }
}

/**
 * 把族谱截图合成成品海报。
 * treeCanvas 已按 scale 放大；装帧尺寸按同一倍率绘制。
 */
export async function composePosterCanvas({
  treeCanvas,
  treeName,
  memberCount,
  generatedAt,
  scale = 1,
}) {
  await ensurePosterFonts()

  const layoutScale = Math.max(scale || 1, 1)
  const chrome = measurePosterChrome()
  const sidePad = chrome.sidePad * layoutScale
  const headerHeight = chrome.headerHeight * layoutScale
  const footerHeight = chrome.footerHeight * layoutScale

  const width = treeCanvas.width + sidePad * 2
  const height = treeCanvas.height + headerHeight + footerHeight

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')

  paintPaperBackground(ctx, width, height)
  ctx.drawImage(treeCanvas, sidePad, headerHeight)

  const title = buildPosterTitle(treeName)
  drawTitleStrip(ctx, { width, title, scale: layoutScale })

  const contentX = sidePad
  const metaY = (POSTER_HEADER_PAD_TOP + POSTER_TITLE_BAND + 10) * layoutScale
  ctx.save()
  ctx.fillStyle = POSTER_INK_MUTED
  ctx.font = `${12 * layoutScale}px ${BODY_FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const meta = [
    `编修日期　${formatPosterEditDate(generatedAt)}`,
    `入谱成员　${memberCount}`,
  ].join('　　')
  ctx.fillText(meta, contentX, metaY)
  ctx.restore()

  paintPosterFrame(ctx, width, height, layoutScale)
  return canvas
}
