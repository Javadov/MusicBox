// Resultatkortet: en bild i storiesformat (1080×1920) att dela efter matchen.
// Ritas på en canvas i telefonen – ingen server behövs.

export interface CardEntry {
  name: string
  total: number
  place: number
  /** emoji-avatarer (en spelare, eller lagets medlemmar) */
  avatars: string[]
  /** lagfärg i lagläge */
  color?: string
  mine?: boolean
}
export interface CardData {
  headline: string
  podium: CardEntry[] // högst 3, i placeringsordning
  highlights: string[] // t.ex. "🎯 3 exakta år"
  subline: string // "10 låtar · Internationell"
  cta: string // "Gissa året – spela gratis med vänner"
  host: string // panoram.app
}

const W = 1080
const H = 1920
const GOLD = '#ffb547'
const INK = '#f3f1fa'
const MUTED = '#a9a3c4'
const BLOCK = ['#ffb547', '#c9c4dd', '#e0915a'] // guld, silver, brons

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Kortar texten med … så att den får plats */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text
  let s = text
  while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1)
  return s + '…'
}

/** Radbryter text i högst `lines` rader */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines = 2): string[] {
  const words = text.split(' ')
  const out: string[] = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (ctx.measureText(next).width > max && line) {
      out.push(line)
      line = w
    } else line = next
  }
  if (line) out.push(line)
  if (out.length > lines) return [...out.slice(0, lines - 1), fit(ctx, out.slice(lines - 1).join(' '), max)]
  return out
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'

export async function drawResultCard(data: CardData): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  // typsnitten måste vara laddade innan de används på canvasen
  await Promise.all([
    document.fonts?.load('700 80px Unbounded'),
    document.fonts?.load('700 40px Inter'),
    document.fonts?.load('500 40px Inter'),
  ]).catch(() => {})

  // Bakgrund: mörklila med varmt sken uppifrån och rosa nerifrån
  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#2b2163')
  bg.addColorStop(0.55, '#1a1540')
  bg.addColorStop(1, '#120e26')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  const glow = (x: number, y: number, r: number, color: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
  glow(W / 2, 760, 620, 'rgba(255,181,71,0.22)')
  glow(W * 0.15, H * 0.92, 560, 'rgba(255,92,138,0.16)')

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'

  // Logga + namn
  const icon = await loadImage('/icon.svg')
  const iconSize = 92
  ctx.font = '700 64px Unbounded, sans-serif'
  const word = 'Panoram'
  const wordW = ctx.measureText(word).width
  const startX = (W - (iconSize + 24 + wordW)) / 2
  if (icon) ctx.drawImage(icon, startX, 130, iconSize, iconSize)
  ctx.fillStyle = INK
  ctx.textAlign = 'left'
  ctx.fillText(word, startX + iconSize + 24, 200)
  ctx.textAlign = 'center'

  // Rubrik
  ctx.fillStyle = GOLD
  ctx.font = '700 84px Unbounded, sans-serif'
  wrap(ctx, data.headline, W - 140, 2).forEach((l, i) => ctx.fillText(l, W / 2, 400 + i * 104))

  // Pallen: 2:an vänster, 1:an mitten, 3:an höger
  const top = data.podium.slice(0, 3)
  const order = top.length === 3 ? [1, 0, 2] : top.length === 2 ? [1, 0] : [0]
  const colW = 300
  const gap = 24
  const totalW = order.length * colW + (order.length - 1) * gap
  const baseY = 1330
  const heights = [470, 370, 290]
  order.forEach((idx, col) => {
    const e = top[idx]
    const x = (W - totalW) / 2 + col * (colW + gap)
    const cx = x + colW / 2
    const h = heights[Math.min(e.place, 3) - 1] ?? 290
    const y = baseY - h

    // pelaren
    const tint = e.color ?? BLOCK[Math.min(e.place, 3) - 1]
    const grad = ctx.createLinearGradient(0, y, 0, baseY)
    grad.addColorStop(0, tint)
    grad.addColorStop(1, 'rgba(255,255,255,0.05)')
    ctx.fillStyle = grad
    ctx.globalAlpha = 0.9
    roundRect(ctx, x, y, colW, h + 40, 28)
    ctx.fill()
    ctx.globalAlpha = 1
    // placering
    ctx.fillStyle = '#15112b'
    ctx.font = '700 88px Unbounded, sans-serif'
    ctx.fillText(String(e.place), cx, y + 110)

    // avatar(er)
    const avs = e.avatars.slice(0, 3)
    const big = avs.length === 1
    const r = big ? 96 : 60
    const ay = y - 230
    avs.forEach((a, i) => {
      const ax = cx + (i - (avs.length - 1) / 2) * (r * 1.55)
      ctx.beginPath()
      ctx.arc(ax, ay, r, 0, Math.PI * 2)
      ctx.fillStyle = '#2f2760'
      ctx.fill()
      if (e.mine) {
        ctx.lineWidth = 8
        ctx.strokeStyle = GOLD
        ctx.stroke()
      }
      ctx.font = `${Math.round(r * 1.15)}px ${EMOJI}`
      ctx.textBaseline = 'middle'
      ctx.fillStyle = INK
      ctx.fillText(a, ax, ay + r * 0.06)
      ctx.textBaseline = 'alphabetic'
    })

    // namn och poäng
    ctx.font = '700 48px Inter, sans-serif'
    ctx.fillStyle = e.mine ? GOLD : INK
    ctx.fillText(fit(ctx, e.name, colW - 10), cx, y - 76)
    ctx.font = '700 44px Unbounded, sans-serif'
    ctx.fillStyle = INK
    ctx.fillText(String(e.total), cx, y - 20)
  })

  // Mina höjdpunkter som brickor
  ctx.font = '700 40px Inter, sans-serif'
  const pills = data.highlights.slice(0, 3)
  if (pills.length) {
    const padX = 34
    const widths = pills.map((p) => ctx.measureText(p).width + padX * 2)
    const rowGap = 20
    // en eller två rader beroende på bredd
    const rows: number[][] = [[]]
    let used = 0
    widths.forEach((w, i) => {
      if (used + w > W - 120 && rows[rows.length - 1].length) {
        rows.push([])
        used = 0
      }
      rows[rows.length - 1].push(i)
      used += w + rowGap
    })
    rows.forEach((row, ri) => {
      const rowW = row.reduce((n, i) => n + widths[i], 0) + rowGap * (row.length - 1)
      let x = (W - rowW) / 2
      const y = 1450 + ri * 112
      row.forEach((i) => {
        ctx.fillStyle = 'rgba(255,255,255,0.08)'
        roundRect(ctx, x, y, widths[i], 88, 44)
        ctx.fill()
        ctx.fillStyle = INK
        ctx.fillText(pills[i], x + widths[i] / 2, y + 58)
        x += widths[i] + rowGap
      })
    })
  }

  // Lista och antal låtar
  ctx.font = '500 38px Inter, sans-serif'
  ctx.fillStyle = MUTED
  ctx.fillText(fit(ctx, data.subline, W - 140), W / 2, 1700)

  // Uppmaning + adress
  ctx.font = '700 42px Inter, sans-serif'
  ctx.fillStyle = INK
  ctx.fillText(fit(ctx, data.cta, W - 120), W / 2, 1790)
  ctx.font = '700 46px Unbounded, sans-serif'
  ctx.fillStyle = GOLD
  ctx.fillText(data.host, W / 2, 1856)

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'))
}
