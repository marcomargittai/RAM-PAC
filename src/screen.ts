// The whole display: header, board, HUD panel, cards, touch pad and boot
// screen, all drawn into one canvas so the CRT pass covers every pixel.

import { LAWS, LEVELS } from './levels'
import { ALERT, GLOW, ICE, VOID, theme, type Theme } from './palette'
import { playerSpot, BOARD_PX, DISPLAY, MONO, brackets, clamp, fill, hideActors, label, panel, render, setTextBoost, tag, warning } from './render'
import { valuation, type Game } from './sim'
import { caughtFor, drawMarket } from './market'
import { drawUpright, lawSprite } from './sprites'
import type { Entry } from './leaderboard'
import { keycap, usingPad } from './input'

const HUD = '"Chakra Petch", "Share Tech Mono", sans-serif'

export type HitId =
  | `wheel${0 | 1 | 2 | 3 | 4}${'u' | 'd'}`
  | 'pause'
  | 'mute'
  | 'full'
  | 'board'
  | 'credit'
  | 'home'
  | 'share'
  | 'menu'
  | 'action'
  | 'skip'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'yes'
  | 'no'
  | 'save'
  | 'again'
  | 'name'
  | 'finale'
  | 'resume'

export interface Hit {
  id: HitId
  x: number
  y: number
  w: number
  h: number
}

export interface Card {
  mode: string
  kicker: string
  title: string
  body: string
  action: string
}

export interface View {
  width: number
  height: number
  touch: boolean
  muted: boolean
  // show how to move over the board (until the player steers in this run)
  hint?: boolean
  full: boolean
  hover: HitId | null
  held: ReadonlySet<HitId>
  card: Card | null
  records: Entry[]
  boot: number
  time: number
}

export interface Frame {
  s: number
  ox: number
  oy: number
  hits: Hit[]
  view: View
}

const BOOT_LINES: Array<[number, string, string]> = [
  [0.15, 'INFINITE LABS // CAPITAL ALLOCATION TERMINAL', ''],
  [0.45, 'FUNDING ROUND .......... ', 'SERIES A'],
  [0.7, 'RAM ON THE MARKET ...... ', 'PLENTY'],
  [0.95, 'RESISTANCE FOUND ....... ', '5'],
  [1.2, 'GROWTH TARGET .......... ', 'INFINITE'],
]

// ?dev in the address shows test shortcuts like skipping a board
// Test mode: open the game with ?dev once and it stays on for that browser
// (?dev=0 turns it off). It shows a SKIP button on every board and keeps test
// scores off the global board.
export const DEV = (() => {
  const q = new URLSearchParams(location.search).get('dev')
  try {
    if (q === '0') localStorage.removeItem('pacram.dev')
    else if (q !== null) localStorage.setItem('pacram.dev', '1')
    return localStorage.getItem('pacram.dev') === '1'
  } catch {
    return q !== null && q !== '0'
  }
})()

export const BOOT_SECONDS = 2.6


export function hit(frame: Frame, id: HitId, x: number, y: number, w: number, h: number): void {
  frame.hits.push({ id, x: frame.ox + x * frame.s, y: frame.oy + y * frame.s, w: w * frame.s, h: h * frame.s })
}

export function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  align: CanvasTextAlign = 'left',
  weight = 600,
  spacing = 0,
): void {
  ctx.fillStyle = color
  ctx.font = `${weight} ${size}px ${HUD}`
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.letterSpacing = `${spacing}px`
  ctx.fillText(value, x, y)
  ctx.letterSpacing = '0px'
}

export function wrap(ctx: CanvasRenderingContext2D, value: string, max: number): string[] {
  const words = value.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > max) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

// The team's PAC-RAM wordmark from the booklet, used wherever the name is drawn.
const WORDMARK = new Image()
WORDMARK.src = `${import.meta.env.BASE_URL}art/logo.png`

export function logo(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left'): void {
  if (value === 'PAC RAM' && WORDMARK.complete && WORDMARK.naturalWidth) {
    const h = size * 1.25
    const w = (h * WORDMARK.naturalWidth) / WORDMARK.naturalHeight
    const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x
    ctx.save()
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(WORDMARK, Math.round(left), Math.round(y - h / 2), Math.round(w), Math.round(h))
    ctx.restore()
    return
  }
  ctx.save()
  ctx.font = `italic 900 ${size}px ${DISPLAY}`
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = Math.max(1.5, size / 22)
  ctx.strokeStyle = ALERT
  ctx.globalAlpha = 0.55
  ctx.strokeText(value, x + 2.5, y + 1)
  ctx.globalAlpha = 1
  ctx.strokeStyle = color
  ctx.strokeText(value, x, y)
  ctx.restore()
}

export function button(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
  id: HitId,
  value: string,
  x: number,
  y: number,
  w: number,
  h: number,
  tone: string,
  size = 14,
): void {
  const lit = frame.view.hover === id || frame.view.held.has(id)
  ctx.fillStyle = lit ? 'rgba(150, 214, 255, 0.16)' : 'rgba(1, 4, 11, 0.6)'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = lit ? ICE : tone
  ctx.globalAlpha = lit ? 1 : 0.75
  ctx.lineWidth = lit ? 2 : 1
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2)
  ctx.globalAlpha = 1
  if (lit) fill(ctx, ALERT, x, y, 5, h)
  text(ctx, value, x + w / 2 + (lit ? 2 : 0), y + h / 2 + 1, size, lit ? ICE : tone, 'center', 600, size * 0.16)
  hit(frame, id, x, y, w, h)
}

export function module(ctx: CanvasRenderingContext2D, title: string, x: number, y: number, w: number, h: number, tone: string): void {
  ctx.fillStyle = 'rgba(150, 214, 255, 0.035)'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = 'rgba(150, 214, 255, 0.16)'
  ctx.lineWidth = 1
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  brackets(ctx, tone, x, y, w, h, 10, 1)
  if (!title) return
  label(ctx, '▸', x + 14, y + 19, 18, ALERT, 'left')
  text(ctx, title.toUpperCase(), x + 28, y + 19, 13, tone, 'left', 700, 3)
}

export function drawScreen(ctx: CanvasRenderingContext2D, game: Game, view: View): Hit[] {
  const th = theme(game.surge > 0, game.levelIndex)
  ctx.save()
  fill(ctx, VOID, 0, 0, view.width, view.height)
  if (view.boot >= 0) {
    drawBoot(ctx, view)
    ctx.restore()
    return []
  }
  drawBackdrop(ctx, view, th)

  const lay = layoutFor(view)
  const frame: Frame = { s: lay.s, ox: lay.ox, oy: lay.oy, hits: [], view }
  ctx.translate(frame.ox, frame.oy)
  ctx.scale(lay.s, lay.s)
  drawComposition(ctx, game, frame, th, lay)
  ctx.restore()
  return frame.hits
}

const PHONE_H = 1190
// landscape: wide enough for a 16:9 screen, with the board in the middle
const WIDE = 1600

export interface Layout {
  portrait: boolean
  phone: boolean
  W: number
  H: number
  s: number
  ox: number
  oy: number
  board: { x: number; y: number; size: number }
}

// The player's position and size on the real screen, for the briefing's fly-in.
export function playerOnScreen(game: Game, view: { width: number; height: number; touch: boolean }): { x: number; y: number; size: number } {
  const lay = layoutFor(view)
  const p = playerSpot(game)
  return { x: lay.ox + (lay.board.x + p.x) * lay.s, y: lay.oy + (lay.board.y + p.y) * lay.s, size: p.size * lay.s }
}

export function layoutFor(view: { width: number; height: number; touch: boolean }): Layout {
  const portrait = view.width < view.height * 1.05
  // a phone held upright gets its own layout: big board, a short readable HUD
  const phone = portrait && view.touch
  const W = portrait ? 800 : WIDE
  const H = phone ? PHONE_H : portrait ? 1190 : 890
  const s = Math.min(view.width / W, view.height / H) * (phone ? 0.98 : 0.94)
  const board = phone ? { x: 20, y: 124, size: 760 } : portrait ? { x: 20, y: 138, size: 760 } : { x: (WIDE - 760) / 2, y: 104, size: 760 }
  return { portrait, phone, W, H, s, ox: (view.width - W * s) / 2, oy: (view.height - H * s) / 2, board }
}

function drawComposition(ctx: CanvasRenderingContext2D, game: Game, frame: Frame, th: Theme, lay: Layout): void {
  if (lay.phone) drawPhone(ctx, game, frame, th, lay)
  else if (lay.portrait) drawPortrait(ctx, game, frame, th, lay.W)
  else drawLandscape(ctx, game, frame, th, lay.W)
}

// The whole interface as one flat image in design units, for the finale to eat.
export function snapshot(game: Game, view: View, scale: number): { canvas: HTMLCanvasElement; lay: Layout } {
  const lay = layoutFor(view)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(lay.W * scale)
  canvas.height = Math.round(lay.H * scale)
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  const th = theme(false, game.levelIndex)
  const frame: Frame = { s: 1, ox: 0, oy: 0, hits: [], view: { ...view, card: null, hover: null } }
  hideActors(true)
  drawComposition(ctx, game, frame, th, lay)
  hideActors(false)
  return { canvas, lay }
}

export function drawBackdrop(ctx: CanvasRenderingContext2D, view: View, th: Theme): void {
  const glow = ctx.createRadialGradient(view.width / 2, view.height * 0.45, 0, view.width / 2, view.height * 0.45, Math.max(view.width, view.height) * 0.7)
  glow.addColorStop(0, 'rgba(110, 180, 255, 0.08)')
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, view.width, view.height)
  ctx.globalAlpha = 0.5
  ctx.fillStyle = th.grid
  for (let y = 12; y < view.height; y += 24) {
    for (let x = 12; x < view.width; x += 24) ctx.fillRect(x, y, 1, 1)
  }
  ctx.globalAlpha = 1
}

function drawBoot(ctx: CanvasRenderingContext2D, view: View): void {
  const t = view.boot
  const size = clamp(Math.min(view.width, view.height) / 26, 15, 26)
  const lineH = size * 1.3
  const left = Math.max(16, view.width / 2 - size * 13)
  let y = view.height / 2 - lineH * 4
  for (const [at, head, value] of BOOT_LINES) {
    if (t >= at) {
      label(ctx, head, left, y, size, at === 0.15 ? ICE : GLOW, 'left')
      if (value) {
        ctx.font = `${size}px ${MONO}`
        label(ctx, value, left + ctx.measureText(head).width, y, size, value === '5' ? ALERT : ICE, 'left')
      }
    }
    y += lineH
  }
  if (t < 1.45) return
  y += lineH * 0.5
  const dots = Math.floor(t * 4) % 2 === 0 ? '...' : ''
  label(ctx, `NOW LOADING ${dots}`, left, y, size, ICE, 'left')
  y += lineH
  const barW = Math.min(view.width - left * 2, size * 26)
  const barH = size * 0.8
  ctx.strokeStyle = ICE
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(left, y - barH / 2, barW, barH, barH / 2)
  ctx.stroke()
  const u = clamp((t - 1.5) / 1, 0, 1)
  const steps = Math.floor(u * 14) / 14
  if (steps > 0) {
    ctx.fillStyle = ICE
    ctx.beginPath()
    ctx.roundRect(left + 4, y - barH / 2 + 4, (barW - 8) * steps, barH - 8, (barH - 8) / 2)
    ctx.fill()
  }
  label(ctx, 'PRESS SELECT TO SKIP', left, y + lineH * 1.3, size * 0.7, 'rgba(150, 214, 255, 0.5)', 'left')
}

function drawHeader(ctx: CanvasRenderingContext2D, game: Game, frame: Frame, W: number, th: Theme, compact: boolean): void {
  label(ctx, 'INC//', 24, 16, 17, GLOW, 'left')
  label(ctx, 'INFINITE LABS · INSERT CAPITAL', 62, 16, 17, ALERT, 'left')
  logo(ctx, 'PAC RAM', 24, 48, compact ? 40 : 36, ICE)

  const bw = compact ? 118 : 104
  const bh = 36
  const by = compact ? 24 : 18
  button(ctx, frame, 'mute', frame.view.muted ? 'SOUND OFF' : 'SOUND ON', W - 24 - bw, by, bw, bh, th.line, 13)
  button(ctx, frame, 'pause', game.mode === 'pause' ? 'RESUME' : 'PAUSE', W - 24 - bw * 2 - 10, by, bw, bh, th.line, 13)
  const fullW = frame.view.full ? 0 : 74
  if (!frame.view.full) button(ctx, frame, 'full', 'FULL', W - 24 - bw * 2 - 10 - 74, by, 64, bh, ALERT, 13)
  // test mode (?dev): skip the board, up here where it can't be missed
  if (DEV) button(ctx, frame, 'skip', 'SKIP LEVEL \u25B8', W - 24 - bw * 2 - 10 - fullW - 150, by, 140, bh, ALERT, 13)

  const era = LEVELS[game.levelIndex]
  const parts: Array<[string, string, string]> = [
    ['ERA', era?.years ?? '', th.line],
  ]
  const ry = compact ? 84 : 38
  ctx.font = `22px ${MONO}`
  const widths = parts.map(([k, v]) => ctx.measureText(`${k} ${v}`).width)
  const total = widths.reduce((a, b) => a + b, 0) + 26 * (parts.length - 1) + 14
  let x = compact ? W / 2 - total / 2 : 620 - total / 2 + 30
  x += 14
  parts.forEach(([k, v, tone], i) => {
    label(ctx, k, x, ry, 22, tone, 'left')
    const kw = ctx.measureText(`${k} `).width
    label(ctx, v, x + kw, ry, 22, ICE, 'left')
    x += widths[i]! + 26
  })

  const line = compact ? 104 : 70
  ctx.globalAlpha = 0.3
  fill(ctx, th.line, 24, line, W - 48, 1)
  ctx.globalAlpha = 1
  fill(ctx, th.line, 24, line - 1, 140, 3)
}

function drawField(ctx: CanvasRenderingContext2D, game: Game, frame: Frame, th: Theme, x: number, y: number): void {
  const size = BOARD_PX
  label(ctx, 'CH 03 // FIELD', x, y - 16, 17, 'rgba(150, 214, 255, 0.55)', 'left')
  label(ctx, 'RP-3000 · VECTOR DISPLAY', x + size, y - 16, 17, 'rgba(150, 214, 255, 0.55)', 'right')
  brackets(ctx, th.line, x - 8, y - 8, size + 16, size + 16, 22, 2)
  ctx.save()
  ctx.translate(x, y)
  ctx.beginPath()
  ctx.rect(0, 0, size, size)
  ctx.clip()
  render(ctx, game)
  ctx.restore()
  const view = frame.view
  if (view.hint && !view.card && (game.mode === 'ready' || game.mode === 'play')) {
    if (view.touch) drawSwipeHint(ctx, x, y, size, view.time)
    else drawKeysHint(ctx, x, y, size, view.time)
  }
  if (view.card) drawCard(ctx, frame, view.card, th, x, y, size)
}

// On the arcade cabinet: the controller, until the player first moves.
function drawKeysHint(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, time: number): void {
  // the arcade controller: red ball stick, red SELECT button, blue MENU button
  const w = 620
  const h = 214
  const left = x + size / 2 - w / 2
  const top = y + 12
  ctx.fillStyle = 'rgba(1, 4, 11, 0.9)'
  ctx.fillRect(left, top, w, h)
  ctx.strokeStyle = 'rgba(150, 214, 255, 0.55)'
  ctx.lineWidth = 2
  ctx.strokeRect(left + 1, top + 1, w - 2, h - 2)
  fill(ctx, ALERT, left, top, 6, h)
  label(ctx, 'THE CONTROLS', x + size / 2, top + 26, 28, ALERT)
  if (!usingPad()) {
    drawKeyboardHint(ctx, left, top, w, time)
    label(ctx, 'eat all the RAM \u00B7 avoid the resistance', x + size / 2, top + h - 20, 22, GLOW)
    return
  }
  // the box
  const bx = left + 40
  const by = top + 50
  const bw = w - 80
  const bh = 110
  ctx.fillStyle = '#0b0b0e'
  ctx.fillRect(bx, by, bw, bh)
  ctx.strokeStyle = '#2a2a33'
  ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2)
  // stick, tilting round the four ways
  const dirs: Array<[number, number]> = [[0, -1], [-1, 0], [0, 1], [1, 0]]
  const [dx, dy] = dirs[Math.floor(time * 2.2) % 4]
  const sx = bx + 90
  const sy = by + bh / 2 + 8
  ctx.fillStyle = '#1c1c22'
  ctx.beginPath()
  ctx.arc(sx, sy, 22, 0, Math.PI * 2)
  ctx.fill()
  const tx = sx + dx * 18
  const ty = sy - 26 + dy * 10
  ctx.strokeStyle = '#c8c8d0'
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.moveTo(sx, sy)
  ctx.lineTo(tx, ty)
  ctx.stroke()
  ball(ctx, tx, ty, 17, '#ff2a3a')
  label(ctx, 'MOVE', sx + 70, by + bh / 2, 22, GLOW)
  // buttons
  const pressA = Math.floor(time * 1.1) % 2 === 0
  const rx = bx + bw - 180
  const ry = by + bh / 2 - 12
  ball(ctx, rx, ry + (pressA ? 2 : 0), 20, '#ff2a3a')
  label(ctx, 'SELECT', rx, ry + 40, 18, '#ff8a92')
  const ux = bx + bw - 70
  ball(ctx, ux, ry + (pressA ? 0 : 2), 20, '#2a5bff')
  label(ctx, 'MENU', ux, ry + 40, 18, '#8fb0ff')
  label(ctx, 'eat all the RAM \u00B7 avoid the resistance', x + size / 2, top + h - 20, 22, GLOW)
}

// The same panel for the keyboard: arrow keys (one lit in turn), ENTER, ESC.
function drawKeyboardHint(ctx: CanvasRenderingContext2D, left: number, top: number, w: number, time: number): void {
  const k = 42
  const cx = left + 150
  const cy = top + 110
  const lit = Math.floor(time * 2.2) % 4
  const keys: Array<[string, number, number]> = [['\u25B2', 0, -1], ['\u25C0', -1, 0], ['\u25BC', 0, 0], ['\u25B6', 1, 0]]
  keys.forEach(([t, dx, dy], i) => keycap(ctx, cx + dx * (k + 6), cy + dy * (k + 6), t, k, i === lit ? 1 : 0.25))
  label(ctx, 'MOVE', cx, cy + k / 2 + 22, 18, GLOW)
  const press = Math.floor(time * 1.1) % 2 === 0
  const ex = left + w - 230
  keycap(ctx, ex, cy - 14, 'ENTER', k, press ? 1 : 0.3)
  label(ctx, 'SELECT', ex, cy + 30, 18, GLOW)
  const sx = left + w - 90
  keycap(ctx, sx, cy - 14, 'ESC', k, press ? 0.3 : 1)
  label(ctx, 'MENU', sx, cy + 30, 18, GLOW)
}

function ball(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)'
  ctx.beginPath()
  ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.3, 0, Math.PI * 2)
  ctx.fill()
}

function drawCard(ctx: CanvasRenderingContext2D, frame: Frame, card: Card, th: Theme, bx: number, by: number, size: number, backdrop = true): void {
  const pause = card.mode === 'pause'
  const tone = card.mode === 'lose' ? ALERT : pause ? GLOW : th.line
  ctx.fillStyle = pause ? 'rgba(1, 4, 11, 0.6)' : 'rgba(1, 4, 11, 0.8)'
  if (backdrop) ctx.fillRect(bx, by, size, size)

  // measure first, so the panel always fits what is in it
  const w = 560
  const pad = 34
  const x = bx + size / 2 - w / 2
  const cx = bx + size / 2
  ctx.font = `25px ${MONO}`
  const body = wrap(ctx, card.body, w - 80)
  const kickerH = card.kicker ? 44 : 0
  const titleH = 56
  const bodyH = body.length * 30
  const buttons: Array<[HitId, string, string]> = pause
    ? [['action', 'RESUME', ICE], ['board', 'LEADERBOARD', GLOW], ['menu', 'MAIN MENU', GLOW]]
    : card.mode === 'lose'
      ? [['finale', 'SEE THE ENDING', ICE], ['save', 'SAVE MY SCORE', ICE], ['menu', 'MAIN MENU', tone]]
      : [['action', card.action.toUpperCase(), tone]]
  const bh = 52
  const gap = 12
  const buttonsH = buttons.length * bh + (buttons.length - 1) * gap
  const h = pad + kickerH + titleH + 14 + bodyH + 26 + buttonsH + pad
  const y = by + size / 2 - h / 2
  panel(ctx, tone, x, y, w, h)
  ctx.fillStyle = 'rgba(150, 214, 255, 0.05)'
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2)

  let cy = y + pad
  if (card.kicker) {
    tag(ctx, card.kicker.toUpperCase(), cx + 2, cy + 12, 22, 'rgba(1, 4, 11, 0.95)', ICE, ALERT)
    cy += kickerH
  }
  const head = card.title.toUpperCase()
  ctx.font = `italic 900 40px ${DISPLAY}`
  const hw = ctx.measureText(head).width
  const lose = card.mode === 'lose'
  if (lose) warning(ctx, cx - hw / 2 - 30, cy + titleH / 2, 36, ALERT)
  const hx = cx + (lose ? 18 : 0)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = ALERT
  ctx.globalAlpha = 0.5
  ctx.fillText(head, hx - 2, cy + titleH / 2 + 2)
  ctx.globalAlpha = 1
  ctx.fillStyle = lose ? ALERT : ICE
  ctx.fillText(head, hx, cy + titleH / 2)
  cy += titleH + 14
  for (const line of body) {
    label(ctx, line, cx, cy + 15, 25, lose ? ICE : GLOW)
    cy += 30
  }
  cy += 26
  const bw = 340
  buttons.forEach(([id, text, color], i) => {
    const pulse = i === 0 && !pause ? 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(frame.view.time * 5.5)) : 1
    ctx.globalAlpha = pulse
    button(ctx, frame, id, text, cx - bw / 2, cy, bw, bh, color, 17)
    ctx.globalAlpha = 1
    cy += bh + gap
  })
}


// During a board the stats panel shows only what matters for playing.
function playing(game: Game): boolean {
  return game.mode === 'ready' || game.mode === 'play' || game.mode === 'pause'
}

function drawLandscape(ctx: CanvasRenderingContext2D, game: Game, frame: Frame, th: Theme, W: number): void {
  drawHeader(ctx, game, frame, W, th, false)
  const bx = (W - 760) / 2
  const caught = game.mode === 'dying' || game.mode === 'lose'
  // when caught, the popup carries the lose card's buttons
  const fieldFrame: Frame = caught ? { ...frame, view: { ...frame.view, card: frame.view.card?.mode === 'lose' ? null : frame.view.card } } : frame
  drawField(ctx, game, fieldFrame, th, bx, 104)
  const px = bx + 760 + 28
  const lean = playing(game)
  drawMarket(ctx, game, px, 96, W - 24 - px, lean ? 196 : 776, frame.view.time, { big: false, lean, caught: false })
  label(ctx, usingPad() ? 'STICK MOVE \u00B7 RED SELECT \u00B7 BLUE MENU' : 'ARROWS MOVE \u00B7 ENTER SELECT \u00B7 ESC MENU', bx + 380, 884, 15, 'rgba(150, 214, 255, 0.3)')
  drawLiveBoard(ctx, game, frame.view, 24, 96, bx - 24 - 28, 776)
  if (caught) drawCaughtPopup(ctx, game, frame, W, 890)
}

// Left of the board: this week's high scores on this machine, with the run
// being played slotted in live, so players watch themselves climb.
let liveRank = -1
let rankChangedAt = -10
function drawLiveBoard(ctx: CanvasRenderingContext2D, game: Game, view: View, x: number, y: number, w: number, h: number): void {
  if (game.mode === 'title') return
  const pad = 18
  ctx.fillStyle = 'rgba(1, 4, 11, 0.55)'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = 'rgba(150, 214, 255, 0.18)'
  ctx.lineWidth = 1
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  brackets(ctx, GLOW, x, y, w, h, 14, 1)
  label(ctx, 'HIGH SCORES', x + pad, y + 26, 26, ICE, 'left')
  label(ctx, 'THIS WEEK \u00B7 LIVE', x + w - pad, y + 28, 15, ALERT, 'right')
  fill(ctx, 'rgba(150, 214, 255, 0.25)', x + pad, y + 48, w - pad * 2, 1)

  // where the current run sits right now
  const records = view.records
  const rank = records.filter((r) => r.score > game.score).length
  if (rank !== liveRank) {
    if (liveRank >= 0 && rank < liveRank) rankChangedAt = view.time
    liveRank = rank
  }
  type Row = { name: string; score: number; at: number; live: boolean }
  const rows: Row[] = records.map((r) => ({ name: r.name || '???', score: r.score, at: r.level, live: false }))
  rows.splice(rank, 0, { name: 'YOU', score: game.score, at: game.levelIndex, live: true })

  const rowH = 46
  const top = y + 82
  const fit = Math.floor((h - 100) / rowH)
  // keep the live row in view: the top of the list, then the rows around you
  let shown: Array<[number, Row] | null> = rows.slice(0, fit).map((r, i) => [i, r])
  if (rank >= fit) {
    const lead = Math.max(3, fit - 6)
    const from = Math.min(rank - 2, rows.length - (fit - lead - 1))
    shown = [...rows.slice(0, lead).map((r, i): [number, Row] => [i, r]), null, ...rows.slice(from, from + fit - lead - 1).map((r, i): [number, Row] => [from + i, r])]
  }
  const flash = Math.max(0, 1 - (view.time - rankChangedAt) / 0.8)
  shown.forEach((item, i) => {
    const ry = top + i * rowH
    if (!item) {
      label(ctx, '\u00B7 \u00B7 \u00B7', x + w / 2, ry, 20, GLOW)
      return
    }
    const [place, r] = item
    if (r.live) {
      ctx.fillStyle = `rgba(255, 45, 111, ${0.16 + 0.3 * flash})`
      ctx.fillRect(x + 8, ry - rowH / 2 + 3, w - 16, rowH - 6)
      fill(ctx, ALERT, x + 8, ry - rowH / 2 + 3, 4, rowH - 6)
    }
    const tone = r.live ? ICE : place < 3 ? ICE : GLOW
    label(ctx, String(place + 1).padStart(2, '0'), x + pad + 4, ry, 24, r.live ? ALERT : tone, 'left')
    label(ctx, r.live ? 'YOU \u25B8' : r.name, x + pad + 52, ry, 24, r.live ? ALERT : tone, 'left')
    label(ctx, valuation(r.score), x + w - pad, ry, 24, tone, 'right')
  })
  if (!records.length) label(ctx, 'be the first on the board', x + w / 2, top + rowH * 1.6, 18, GLOW)
  if (flash > 0 && rank === 0 && records.length) label(ctx, 'NEW #1', x + w / 2, y + h - 22, 20, ALERT)
}

// Caught: everything dims, and the part of the resistance that got you takes
// the middle of the screen. Nothing moves on until the player presses on.
function drawCaughtPopup(ctx: CanvasRenderingContext2D, game: Game, frame: Frame, W: number, H: number): void {
  const ghost = game.ghosts.find((g) => g.name === game.caughtName)
  const law = ghost ? LAWS[ghost.law] : undefined
  const ink = law?.color ?? ALERT
  const lose = game.mode === 'lose'
  const t = caughtFor(game)
  const time = frame.view.time
  ctx.fillStyle = 'rgba(0, 0, 0, 0.66)'
  ctx.fillRect(-W, -H, W * 3, H * 3)

  const w = 860
  const h = 470
  const x = W / 2 - w / 2
  const y = 104 + 380 - h / 2
  panel(ctx, ALERT, x, y, w, h)
  ctx.fillStyle = 'rgba(8, 0, 3, 0.9)'
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2)
  fill(ctx, ALERT, x, y, 6, h)

  // the ghost on the left, slamming in then bobbing
  const gcx = x + 200
  const slam = clamp(t / 0.25, 0, 1)
  const size = 250 * (1 + (1 - slam) * (1 - slam) * 0.8)
  const gy = y + h / 2 + Math.sin(time * 5) * 4
  const glow = ctx.createRadialGradient(gcx, gy, size * 0.1, gcx, gy, size * 0.9)
  glow.addColorStop(0, `${ink}66`)
  glow.addColorStop(1, `${ink}00`)
  ctx.fillStyle = glow
  ctx.fillRect(gcx - size, gy - size, size * 2, size * 2)
  const art = ghost ? lawSprite(ghost.law, 'body') : null
  if (art) drawUpright(ctx, art, gcx, gy, size)
  brackets(ctx, ALERT, gcx - 250 / 2 - 14, y + h / 2 - 250 / 2 - 14, 250 + 28, 250 + 28, 22, 2)

  // the words on the right
  const tx = x + 400
  const tw = w - 400 - 44
  tag(ctx, lose ? 'OUT OF LIVES' : 'STOPPED BY', tx + 90, y + 56, 22, 'rgba(1, 4, 11, 0.95)', ICE, ALERT)
  ctx.font = `italic 900 46px ${DISPLAY}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = ink
  ctx.fillText((law?.name ?? game.caughtName).toUpperCase(), tx, y + 116, tw)
  ctx.font = `21px ${MONO}`
  let ly = y + 162
  for (const line of wrap(ctx, law?.about ?? '', tw)) {
    label(ctx, line, tx, ly, 21, ICE, 'left')
    ly += 28
  }
  const lives = Math.max(0, game.lives - 1)
  const status = lose ? 'NO LIVES LEFT' : `${lives} ${lives === 1 ? 'LIFE' : 'LIVES'} LEFT THIS ERA`
  label(ctx, status, tx, ly + 18, 22, GLOW, 'left')
  for (let i = 0; i < 3 && !lose; i++) {
    ctx.globalAlpha = i < lives ? 1 : 0.2
    ctx.fillStyle = '#7ff3e6'
    ctx.beginPath()
    ctx.arc(tx + 14 + i * 36, ly + 58, 12, 0.25 * Math.PI, 1.75 * Math.PI)
    ctx.lineTo(tx + 14 + i * 36, ly + 58)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  const bh = 56
  const by = y + h - 44 - bh
  if (lose) {
    const bw = (tw - 14) / 2
    button(ctx, frame, 'finale', 'SEE THE ENDING \u25B8', tx, by - bh - 14, tw, bh, ICE, 20)
    button(ctx, frame, 'save', 'SAVE MY SCORE', tx, by, bw, bh, ICE, 18)
    button(ctx, frame, 'menu', 'MAIN MENU', tx + bw + 14, by, bw, bh, ALERT, 18)
  } else {
    button(ctx, frame, 'action', 'CONTINUE \u25B8', tx, by, tw, bh, ICE, 22)
  }
}

// Cards on a phone are drawn larger, around the board's centre. The frame is
// adjusted to match so taps land on the scaled buttons.
function drawPhoneCard(ctx: CanvasRenderingContext2D, frame: Frame, card: Card, th: Theme, bx: number, by: number, size: number): void {
  const peek = card.mode === 'pause'
  ctx.fillStyle = peek ? 'rgba(1, 4, 11, 0.55)' : 'rgba(1, 4, 11, 0.82)'
  ctx.fillRect(bx, by, size, size)
  const k = 1.32
  const cx = bx + size / 2
  const cy = by + size / 2
  const scaled: Frame = { ...frame, s: frame.s * k, ox: frame.ox + frame.s * cx * (1 - k), oy: frame.oy + frame.s * cy * (1 - k) }
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(k, k)
  ctx.translate(-cx, -cy)
  drawCard(ctx, scaled, card, th, bx, by, size, false)
  ctx.restore()
}

// A finger sliding across the board: you steer by swiping, anywhere.
function drawSwipeHint(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, time: number): void {
  const w = 600
  const h = 230
  const left = x + size / 2 - w / 2
  const top = y + size - h - 60
  ctx.fillStyle = 'rgba(1, 4, 11, 0.86)'
  ctx.fillRect(left, top, w, h)
  ctx.strokeStyle = 'rgba(150, 214, 255, 0.5)'
  ctx.lineWidth = 2
  ctx.strokeRect(left + 1, top + 1, w - 2, h - 2)
  fill(ctx, ALERT, left, top, 6, h)
  const u = (time * 0.9) % 1
  const ease = u < 0.7 ? u / 0.7 : 1
  const fx = left + 150 + ease * (w - 300)
  const fy = top + 70
  const fade = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3
  ctx.globalAlpha = 0.35 * fade
  ctx.strokeStyle = ICE
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.moveTo(left + 150, fy)
  ctx.lineTo(fx, fy)
  ctx.stroke()
  ctx.globalAlpha = fade
  ctx.fillStyle = ICE
  ctx.beginPath()
  ctx.arc(fx, fy, 22, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 0.4 * fade
  ctx.beginPath()
  ctx.arc(fx, fy, 34 + 8 * Math.sin(time * 8), 0, Math.PI * 2)
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.globalAlpha = 1
  label(ctx, 'SWIPE TO STEER', x + size / 2, top + 140, 50, ICE)
  label(ctx, 'anywhere on the screen', x + size / 2, top + 190, 32, GLOW)
}

function iconButton(ctx: CanvasRenderingContext2D, frame: Frame, id: HitId, glyph: string, x: number, y: number, tone: string): void {
  button(ctx, frame, id, glyph, x, y, 84, 72, tone, 30)
}

function drawPhone(ctx: CanvasRenderingContext2D, game: Game, frame: Frame, th: Theme, lay: Layout): void {
  const W = lay.W
  const b = lay.board
  const view = frame.view

  // header: the name, the board you are on, pause and sound
  logo(ctx, 'PAC RAM', 22, 50, 46, ICE)
  const level = LEVELS[game.levelIndex]
  label(ctx, `BOARD ${game.levelIndex + 1} · ${(level?.name ?? '').toUpperCase()}`, 24, 96, 28, GLOW, 'left')
  iconButton(ctx, frame, 'mute', view.muted ? '✕' : '♪', W - 20 - 84, 14, th.line)
  iconButton(ctx, frame, 'pause', game.mode === 'pause' ? '▶' : 'II', W - 20 - 84 * 2 - 12, 14, th.line)
  if (!view.full && document.fullscreenEnabled) iconButton(ctx, frame, 'full', '⤢', W - 20 - 84 * 3 - 24, 14, ALERT)

  // the board
  const size = BOARD_PX
  brackets(ctx, th.line, b.x - 8, b.y - 8, size + 16, size + 16, 22, 2)
  ctx.save()
  ctx.translate(b.x, b.y)
  ctx.beginPath()
  ctx.rect(0, 0, size, size)
  ctx.clip()
  setTextBoost(1.4)
  render(ctx, game)
  setTextBoost(1)
  ctx.restore()
  if (view.hint && !view.card && (game.mode === 'ready' || game.mode === 'play')) drawSwipeHint(ctx, b.x, b.y, size, view.time)
  if (view.card) drawPhoneCard(ctx, frame, view.card, th, b.x, b.y, size)

  // under the board: the stock ticker
  const y0 = b.y + size + 22
  drawMarket(ctx, game, 20, y0, W - 40, PHONE_H - y0 - 14, view.time, { big: true, lean: playing(game) })
  if (DEV) {
    ctx.globalAlpha = 0.8
    button(ctx, frame, 'skip', 'SKIP LEVEL \u25B8', W - 20 - 210, 92, 210, 44, ALERT, 20)
    ctx.globalAlpha = 1
  }
}

function drawPortrait(ctx: CanvasRenderingContext2D, game: Game, frame: Frame, th: Theme, W: number): void {
  drawHeader(ctx, game, frame, W, th, true)
  drawField(ctx, game, frame, th, 20, 138)
  drawMarket(ctx, game, 20, 916, W - 40, 254, frame.view.time, { big: false, lean: playing(game) })
}
