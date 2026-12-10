// Which controls the on-screen hints show: the cabinet's stick and buttons, or
// the keyboard. Both always work; the hints follow whatever was used last.
//
// The cabinet's encoder either reports as a gamepad (gamepad.ts turns that into
// synthetic key events) or, in keyboard mode, sends MAME keys. Synthetic events
// and MAME keys mean the cabinet. Arrow keys mean the keyboard, unless the
// cabinet has already sent MAME keys (then its stick sends arrows too).

export type InputMode = 'pad' | 'keys'

// The packaged cabinet build serves the game from 127.0.0.1: start with the
// cabinet's hints there, and with the keyboard's on the web.
let mode: InputMode = location.hostname === '127.0.0.1' ? 'pad' : 'keys'
let mameSeen = false

const SHARED = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '])

export function inputMode(): InputMode {
  return mode
}

export function usingPad(): boolean {
  return mode === 'pad'
}

/** gamepad.ts calls this for each MAME key the cabinet sends in keyboard mode. */
export function noteCabinetKeys(): void {
  mameSeen = true
  mode = 'pad'
}

/** Call with every keydown: switches the hints to the device that sent it. */
export function noteKey(event: KeyboardEvent): void {
  if (!event.isTrusted) {
    mode = 'pad'
    return
  }
  if (SHARED.has(event.key) && mameSeen) return
  mode = 'keys'
}

/** A keyboard key drawn as a keycap, centred on x, y. Returns its width. */
export function keycap(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, h: number, glow = 1): number {
  ctx.save()
  const size = Math.round(h * 0.42)
  ctx.font = `${size}px "Share Tech Mono", ui-monospace, monospace`
  const w = Math.max(h, ctx.measureText(text).width + h * 0.6)
  const left = x - w / 2
  const top = y - h / 2
  ctx.shadowColor = '#96d6ff'
  ctx.shadowBlur = h * 0.35 * glow
  ctx.fillStyle = '#0d1420'
  ctx.fillRect(left, top, w, h)
  ctx.shadowBlur = 0
  ctx.fillStyle = '#18233a'
  ctx.fillRect(left + 3, top + 2, w - 6, h - 8)
  ctx.strokeStyle = `rgba(150, 214, 255, ${0.5 + 0.4 * glow})`
  ctx.lineWidth = 2
  ctx.strokeRect(left + 1, top + 1, w - 2, h - 2)
  ctx.fillStyle = '#cfe9ff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y - 2)
  ctx.restore()
  return w
}
