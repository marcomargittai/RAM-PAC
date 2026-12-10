// Arcade cabinet support. The cabinet's stick and buttons go through a generic
// "zero delay" USB encoder. Every input it can send is turned into the key the
// game already understands, so each screen works with the cabinet exactly as it
// does with a keyboard:
//
//   stick        -> arrow keys (move in a board; on other screens it moves a
//                   highlight between the buttons, see main.ts)
//   SELECT       -> Enter (start, continue, confirm)
//   BACK/MENU    -> Escape (pause during a board, skip a news scene, go back)
//
// How the encoder reports itself depends on the model and how it was wired, so
// this accepts all the usual ways:
//   - stick as axes 0/1, as a hat switch (axis 9 in Chrome), as d-pad buttons,
//     or on another axis pair
//   - any button: one of them is MENU, every other one is SELECT
//   - encoders switched to keyboard mode (MAME keys): arrows, Ctrl/Alt/Shift/
//     Space/5 are SELECT, Tab is MENU
//
// Which button is MENU: button 1 by default. Hold the MENU button for three
// seconds on the title screen and it becomes MENU (remembered in this browser), or
// open the game once with ?menu=<n>. Open with ?pad for a live readout.
//
// The Gamepad API only works on a secure page: localhost, 127.0.0.1 or https.

import { noteCabinetKeys } from './input'

type Key = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'

const params = new URLSearchParams(location.search)
const STORE = 'pacram.menuButton'
if (params.has('menu')) {
  const n = Number(params.get('menu'))
  if (Number.isInteger(n) && n >= 0) localStorage.setItem(STORE, String(n))
}
let menuButton = Number(localStorage.getItem(STORE) ?? 1)
const SHOW_READOUT = params.has('pad')
const DEAD = 0.5
const HOLD_TO_SET = 3000

// Only the title screen may reassign MENU, so a player holding SELECT in a board never does.
let canSetMenu: () => boolean = () => false
export function allowMenuSetup(check: () => boolean): void {
  canSetMenu = check
}

let seen = false
/** True once a controller has been used on this page. */
export function padSeen(): boolean {
  return seen
}

let held: Key | null = null
const down = new Set<string>()
let readout: HTMLDivElement | null = null
let lastKey = '-'
// when each button went down, to spot the three-second hold that sets MENU
const since = new Map<string, number>()
// buttons that went down while the title screen was up (they act on release)
const onTitle = new Set<string>()
// resting value of each extra axis the first time we saw the pad
const rest = new Map<string, number[]>()

function send(type: 'keydown' | 'keyup', key: string): void {
  window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }))
}

let noteEl: HTMLDivElement | null = null
let noteTimer = 0
function note(text: string, ms = 4000): void {
  if (!noteEl) {
    noteEl = document.createElement('div')
    noteEl.style.cssText =
      'position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:99999;padding:10px 16px;background:rgba(10,0,20,.92);border:1px solid #ff4fd8;color:#ffd6f5;font:14px monospace;pointer-events:none;text-align:center;white-space:pre'
    document.body.appendChild(noteEl)
  }
  noteEl.textContent = text
  noteEl.style.display = 'block'
  clearTimeout(noteTimer)
  noteTimer = window.setTimeout(() => {
    if (noteEl) noteEl.style.display = 'none'
  }, ms)
}

// A hat switch reports on one axis: -1 is up, and the value steps by 2/7 for
// each eighth turn clockwise. Anything outside -1..1 means centred.
function hat(value: number): Key | null {
  if (value > 1.05 || value < -1.05) return null
  const step = Math.round(((value + 1) * 7) / 2) % 8
  return (['ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowUp'] as const)[step]!
}

function fromPair(x: number, y: number): Key | null {
  if (Math.abs(x) <= DEAD && Math.abs(y) <= DEAD) return null
  if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'ArrowLeft' : 'ArrowRight'
  return y < 0 ? 'ArrowUp' : 'ArrowDown'
}

function isPressed(button: GamepadButton | undefined): boolean {
  return !!button && (button.pressed || button.value > 0.5)
}

function direction(pad: Gamepad): Key | null {
  const b = (i: number) => isPressed(pad.buttons[i])
  if (pad.mapping === 'standard') {
    if (b(12)) return 'ArrowUp'
    if (b(13)) return 'ArrowDown'
    if (b(14)) return 'ArrowLeft'
    if (b(15)) return 'ArrowRight'
  }
  // a digital stick on axes 0/1 rests at 0 on every encoder
  const main = fromPair(pad.axes[0] ?? 0, pad.axes[1] ?? 0)
  if (main) return main
  // Chrome puts a DirectInput hat switch on axis 9
  if (pad.axes.length > 9) {
    const h = hat(pad.axes[9] ?? 9)
    if (h) return h
  }
  // some encoders put the stick on another axis pair; only trust axes that
  // rested at 0 when we first saw them, so triggers resting at -1 are ignored
  const key = `${pad.index}:${pad.id}`
  if (!rest.has(key)) rest.set(key, [...pad.axes])
  const base = rest.get(key)!
  for (let i = 2; i + 1 < pad.axes.length; i += 2) {
    if (i === 9 || i + 1 === 9) continue
    if (Math.abs(base[i] ?? 1) > 0.2 || Math.abs(base[i + 1] ?? 1) > 0.2) continue
    const d = fromPair(pad.axes[i] ?? 0, pad.axes[i + 1] ?? 0)
    if (d) return d
  }
  return null
}

function poll(): void {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((p): p is Gamepad => !!p) : []
  let dir: Key | null = null
  const pressed = new Set<string>()
  const now = performance.now()
  const buttonsDown = new Set<string>()
  const setup = canSetMenu()
  for (const pad of pads) {
    dir ??= direction(pad)
    if (!seen && (dir || pad.buttons.some(isPressed))) seen = true
    pad.buttons.forEach((button, i) => {
      if (!isPressed(button)) return
      if (pad.mapping === 'standard' && i >= 12 && i <= 15) return
      const id = `${pad.index}:${i}`
      buttonsDown.add(id)
      if (!since.has(id)) {
        since.set(id, now)
        if (setup) onTitle.add(id)
      }
      // on the title screen a button acts on release, so holding one for three
      // seconds can make it MENU without starting the game
      if (onTitle.has(id)) {
        if (setup && now - since.get(id)! > HOLD_TO_SET && i !== menuButton) {
          menuButton = i
          localStorage.setItem(STORE, String(i))
          note(`This button (${i}) is now MENU.\nEvery other button is SELECT.`)
        }
        return
      }
      pressed.add(i === menuButton ? 'Escape' : 'Enter')
    })
  }
  for (const [id, t] of [...since]) {
    if (buttonsDown.has(id)) continue
    since.delete(id)
    const began = onTitle.delete(id)
    const i = Number(id.split(':')[1])
    // a short tap on the title: SELECT presses the highlighted option, MENU
    // does nothing there
    if (began && setup && now - t < HOLD_TO_SET && !Number.isNaN(i)) {
      const key = i === menuButton ? 'Escape' : 'Enter'
      send('keydown', key)
      send('keyup', key)
    }
  }
  if (dir !== held) {
    if (held) send('keyup', held)
    if (dir) send('keydown', dir)
    held = dir
  }
  for (const key of pressed) if (!down.has(key)) send('keydown', key)
  for (const key of down) if (!pressed.has(key)) send('keyup', key)
  down.clear()
  for (const key of pressed) down.add(key)
  if (SHOW_READOUT) showReadout(pads)
  requestAnimationFrame(poll)
}

function showReadout(pads: Gamepad[]): void {
  if (!readout) {
    readout = document.createElement('div')
    readout.style.cssText =
      'position:fixed;left:8px;bottom:8px;z-index:99999;padding:8px 10px;background:rgba(0,0,0,.8);color:#ff4fd8;font:12px monospace;white-space:pre;pointer-events:none'
    document.body.appendChild(readout)
  }
  const head = window.isSecureContext ? '' : 'NOT A SECURE PAGE: open it on localhost, 127.0.0.1 or https\n'
  readout.textContent =
    head +
    (pads.length
      ? pads
          .map(
            (p) =>
              `${p.id}\nmapping: ${p.mapping || 'none'}  menu button: ${menuButton}\naxes: ${p.axes.map((a) => a.toFixed(2)).join(' ')}\npressed: ${p.buttons.map((b, i) => (isPressed(b) ? i : null)).filter((i) => i !== null).join(' ') || '-'}  stick: ${held ?? '-'}`,
          )
          .join('\n\n')
      : 'no gamepad yet: press a button on it') +
    `\nlast key: ${lastKey}`
}

// Encoders in keyboard mode send MAME's default keys. Arrows already work;
// map the button keys onto the game's own. Typing a name is left alone.
const KEYBOARD_MODE: Record<string, string> = {
  Control: 'Enter',
  Alt: 'Enter',
  Shift: 'Enter',
  '5': 'Enter',
  Tab: 'Escape',
  Backspace: 'Escape',
}
for (const type of ['keydown', 'keyup'] as const) {
  window.addEventListener(
    type,
    (event) => {
      if (!event.isTrusted) return
      if (type === 'keydown') lastKey = event.key === ' ' ? 'Space' : event.key
      const to = KEYBOARD_MODE[event.key]
      if (!to) return
      if (document.activeElement instanceof HTMLInputElement) return
      if (type === 'keydown') noteCabinetKeys()
      event.preventDefault()
      event.stopImmediatePropagation()
      if (type === 'keydown' && event.repeat) return
      send(type, to)
    },
    { capture: true },
  )
}

if (typeof navigator !== 'undefined' && 'getGamepads' in navigator) {
  window.addEventListener('gamepadconnected', (event) => {
    note(`Controller connected\n${event.gamepad.id.slice(0, 48)}\nButtons swapped? Hold MENU for 3 s on the title screen`, 5000)
  })
  if (!window.isSecureContext) {
    console.warn('PAC RAM: the controller needs a secure page (localhost, 127.0.0.1 or https).')
  }
  requestAnimationFrame(poll)
}
