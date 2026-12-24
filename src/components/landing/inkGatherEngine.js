const HIGHLIGHT_CHARS = ["赵", "钱", "孙", "李", "周", "吴", "郑", "王"]
const AMBIENT_CHARS = [
  "冯", "陈", "褚", "卫", "蒋", "沈", "韩", "杨",
  "朱", "秦", "尤", "许", "何", "吕", "施", "张",
  "孔", "曹", "严", "华", "金", "魏", "陶", "姜",
  "戚", "谢", "邹", "喻", "柏", "水", "窦", "章",
  "云", "苏", "潘", "葛", "奚", "范", "彭", "郎",
  "鲁", "韦", "昌", "马", "苗", "凤", "花", "方",
  "俞", "任", "袁", "柳", "酆", "鲍", "史", "唐",
  "费", "廉", "岑", "薛", "雷", "贺", "倪", "汤",
  "滕", "殷", "罗", "毕", "郝", "邬", "安", "常",
  "乐", "于", "时", "傅", "皮", "卞", "齐", "康",
  "伍", "余", "元", "卜", "顾", "孟", "平", "黄",
  "和", "穆", "萧", "尹", "姚", "邵", "湛", "汪",
  "祁", "毛", "禹", "狄", "米", "贝", "明", "臧",
  "计", "伏", "成", "戴", "谈", "宋", "茅", "庞",
  "熊", "纪", "舒", "屈", "项", "祝", "董", "梁",
  "杜", "阮", "蓝", "闵", "席", "季", "麻", "强",
  "贾", "路", "娄", "危", "江", "童", "颜", "郭",
  "梅", "盛", "林", "刁", "钟", "徐", "邱", "骆",
  "高", "夏", "蔡", "田", "樊", "胡", "凌", "霍",
]
const INK = "#2C2A27"
const INK_MUTED = "rgba(74, 68, 60, 0.42)"
const GOLD = "#C5A059"
const GOLD_SOFT = "rgba(197, 160, 89, 0.45)"

function clampDpr(value) {
  return Math.min(2, Math.max(1, value || 1))
}

function easeInOutQuart(t) {
  return t < 0.5 ? 8 * t * t * t * t : 1 - ((-2 * t + 2) ** 4) / 2
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)]
}

export function createInkGatherEngine(canvas, options = {}) {
  const ctx = canvas.getContext("2d", { alpha: true })
  const compact = Boolean(options.compact)
  const reduced = Boolean(options.reduced)
  const getSafeZone =
    options.getSafeZone ||
    (() => ({
      x: canvas.clientWidth / 2,
      y: canvas.clientHeight * 0.42,
      r: 128,
    }))
  const fontFamily = options.fontFamily || '"Huiwen Mincho", "Zhuque Fangsong", "Songti SC", serif'
  const maxChars = compact ? 16 : 28

  const chars = []
  const dust = []
  const ripples = []
  let raf = 0
  let running = false
  let idle = false
  let lastTs = 0
  let idleWait = 0
  let width = 0
  let height = 0
  let dpr = 1
  let frameZone = null

  function resize() {
    width = canvas.clientWidth || window.innerWidth
    height = canvas.clientHeight || window.innerHeight
    dpr = clampDpr(window.devicePixelRatio)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  function spawnDust() {
    dust.length = 0
    const count = compact ? 16 : 32
    for (let i = 0; i < count; i += 1) {
      dust.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 0.6 + Math.random() * 1.2,
        vy: -6 - Math.random() * 10,
        vx: (Math.random() - 0.5) * 6,
        alpha: 0.16 + Math.random() * 0.22,
      })
    }
  }

  function makeChar({ idleChar = false } = {}) {
    const zone = frameZone || getSafeZone()
    const highlight = Math.random() < (idleChar ? 0.45 : 0.24)
    const startR = Math.max(width, height) * (0.55 + Math.random() * 0.2)
    const size = highlight
      ? (compact ? 16 : 18) + Math.random() * (compact ? 6 : 8)
      : (compact ? 12 : 13) + Math.random() * (compact ? 5 : 7)
    return {
      char: pick(highlight ? HIGHLIGHT_CHARS : AMBIENT_CHARS),
      highlight,
      startR: Math.max(startR, zone.r + 80),
      safeR: zone.r,
      startTheta: Math.random() * Math.PI * 2,
      spinTurns: 1.15 + Math.random() * 0.7,
      duration: idleChar ? 2.5 + Math.random() * 0.7 : 1.3 + Math.random() * 0.5,
      delay: idleChar ? 0 : Math.random() * 1.05,
      age: 0,
      size,
      color: highlight ? (Math.random() < 0.55 ? GOLD : INK) : INK_MUTED,
      glow: highlight && !compact && Math.random() < 0.55,
      history: [],
      done: false,
      idleChar,
      exiting: false,
      exitAge: 0,
      zone,
    }
  }

  function spawnGather() {
    chars.length = 0
    const count = Math.min(maxChars, compact ? 16 : 28)
    for (let i = 0; i < count; i += 1) chars.push(makeChar())
  }

  function spawnIdleChars() {
    if (chars.length >= maxChars) return
    const room = maxChars - chars.length
    const count = Math.min(room, Math.random() < 0.4 ? 2 : 1)
    for (let i = 0; i < count; i += 1) chars.push(makeChar({ idleChar: true }))
  }

  function addRipple(x, y, strength = 1) {
    ripples.push({
      x,
      y,
      r: 6,
      max: 42 + strength * 24,
      alpha: 0.24 * strength,
      width: 0.8,
    })
  }

  function dismissGather() {
    for (const item of chars) {
      if (item.idleChar || item.done) continue
      if (item.age < item.delay) {
        item.done = true
        continue
      }
      item.exiting = true
      item.exitAge = 0
      item.exitAlpha = item.alpha || 0.4
      item.exitScale = item.scale || 1
      item.exitX = item.x
      item.exitY = item.y
    }
  }

  function updateExit(item, dt) {
    item.exitAge += dt
    const t = Math.min(1, item.exitAge / 0.48)
    const zone = frameZone || getSafeZone()
    const dx = zone.x - item.exitX
    const dy = zone.y - item.exitY
    item.x = item.exitX + dx * t * 0.18
    item.y = item.exitY + dy * t * 0.18
    item.scale = item.exitScale * (1 - t * 0.42)
    item.alpha = item.exitAlpha * (1 - t)
    item.history.length = 0
    if (t >= 1) item.done = true
  }

  function updateChar(item, dt) {
    if (item.exiting) {
      updateExit(item, dt)
      return
    }

    item.age += dt
    const local = item.age - item.delay
    if (local < 0) return

    const zone = frameZone || getSafeZone()
    item.zone = zone
    item.safeR = zone.r
    const progress = Math.min(1, local / item.duration)
    const eased = easeInOutQuart(progress)
    const currentR = item.safeR + (item.startR - item.safeR) * (1 - eased)
    const currentTheta = item.startTheta + progress * item.spinTurns
    const x = zone.x + Math.cos(currentTheta) * currentR
    const y = zone.y + Math.sin(currentTheta) * currentR
    let scale = 0.74 + progress * 0.4
    if (progress > 0.72) scale = lerp(1.14, 0.42, (progress - 0.72) / 0.28)
    let alpha = item.highlight ? 0.28 + progress * 0.62 : 0.16 + progress * 0.38
    if (progress < 0.18) alpha *= progress / 0.18
    if (progress > 0.68) alpha *= 1 - (progress - 0.68) / 0.32
    const edge = currentR - item.safeR
    if (edge < 36) alpha *= Math.max(0, edge / 36)
    item.x = x
    item.y = y
    item.scale = scale
    item.alpha = Math.max(0, alpha)
    item.history.push({ x, y, scale, alpha: item.alpha })
    if (item.history.length > 3) item.history.shift()
    if (progress >= 1 && !item.done) {
      item.done = true
      addRipple(zone.x, zone.y, item.idleChar ? 0.4 : 0.62)
    }
  }

  function drawChar(item) {
    if ((!item.exiting && item.age < item.delay) || item.done || item.alpha <= 0.02) return
    ctx.save()
    ctx.font = `${item.size}px ${fontFamily}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    item.history.slice(0, -1).forEach((ghost, index) => {
      ctx.globalAlpha = ghost.alpha * (0.1 + index * 0.07)
      ctx.fillStyle = item.color
      ctx.save()
      ctx.translate(ghost.x, ghost.y)
      ctx.scale(ghost.scale, ghost.scale)
      ctx.fillText(item.char, 0, 0)
      ctx.restore()
    })
    ctx.globalAlpha = item.alpha
    ctx.fillStyle = item.color
    if (item.glow) {
      ctx.shadowBlur = 8
      ctx.shadowColor = GOLD_SOFT
    }
    ctx.translate(item.x, item.y)
    ctx.scale(item.scale, item.scale)
    ctx.fillText(item.char, 0, 0)
    ctx.restore()
  }

  function drawDust(dt) {
    for (const mote of dust) {
      mote.x += mote.vx * dt
      mote.y += mote.vy * dt
      if (mote.y < -8) {
        mote.y = height + 6
        mote.x = Math.random() * width
      }
      if (mote.x < -8) mote.x = width + 6
      if (mote.x > width + 8) mote.x = -6
      ctx.beginPath()
      ctx.fillStyle = GOLD
      ctx.globalAlpha = mote.alpha
      ctx.arc(mote.x, mote.y, mote.r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  function drawRipples(dt) {
    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      const ring = ripples[i]
      ring.r += 38 * dt
      ring.alpha *= 0.965
      ctx.beginPath()
      ctx.strokeStyle = GOLD
      ctx.globalAlpha = Math.max(0, ring.alpha)
      ctx.lineWidth = ring.width
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2)
      ctx.stroke()
      if (ring.r >= ring.max || ring.alpha < 0.02) ripples.splice(i, 1)
    }
    ctx.globalAlpha = 1
  }

  function frame(ts) {
    if (!running) return
    const dt = Math.min(0.033, lastTs ? (ts - lastTs) / 1000 : 0.016)
    lastTs = ts
    ctx.clearRect(0, 0, width, height)
    frameZone = getSafeZone()

    if (!reduced) {
      drawDust(dt)
      for (let i = chars.length - 1; i >= 0; i -= 1) {
        updateChar(chars[i], dt)
        drawChar(chars[i])
        if (chars[i].done) chars.splice(i, 1)
      }
      drawRipples(dt)

      if (idle) {
        idleWait -= dt
        if (idleWait <= 0) {
          spawnIdleChars()
          idleWait = 1.6 + Math.random() * 0.5
        }
      }
    }

    raf = requestAnimationFrame(frame)
  }

  function startLoop() {
    if (running || reduced) return
    running = true
    lastTs = 0
    raf = requestAnimationFrame(frame)
  }

  function stopLoop() {
    running = false
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  function onVisibility() {
    if (document.hidden) stopLoop()
    else if (!reduced) startLoop()
  }

  resize()
  spawnDust()
  window.addEventListener("resize", resize)
  document.addEventListener("visibilitychange", onVisibility)

  return {
    resize,
    startGather() {
      if (reduced) return
      idle = false
      spawnGather()
      startLoop()
    },
    dismissGather,
    startIdle() {
      if (reduced) return
      dismissGather()
      idle = true
      idleWait = 0.8
      startLoop()
    },
    pulse() {
      if (reduced) return
      const zone = frameZone || getSafeZone()
      addRipple(zone.x, zone.y, 1.1)
      startLoop()
    },
    destroy() {
      stopLoop()
      window.removeEventListener("resize", resize)
      document.removeEventListener("visibilitychange", onVisibility)
      ctx.clearRect(0, 0, width, height)
    },
  }
}
