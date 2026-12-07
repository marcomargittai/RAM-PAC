// Arcade cabinet support: the cabinet's stick and buttons go through a generic
// USB encoder, which the browser sees as a gamepad. Every input is turned into
// the key the game already understands, so each screen works with the cabinet
// exactly as it does with a keyboard.
//
//   stick        -> arrow keys (move, pick answers)
//   SELECT       -> Enter (start, continue, confirm)
//   MENU         -> P (pause menu; also skips a story scene)
//
// Which button is which depends on how the encoder was wired. By default
// button 1 is MENU and every other button is SELECT. To change it, open the
// game once with ?menu=<n> (it is remembered in this browser). Open with ?pad
// to show a small readout of the stick and the button numbers as they are pressed.

type Key = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'

const params = new URLSearchParams(location.search)
const STORE = 'pacram.menuButton'
if (params.has('menu')) {
  const n = Number(params.get('menu'))
  if (Number.isInteger(n) && n >= 0) localStorage.setItem(STORE, String(n))
}
const MENU_BUTTON = Number(localStorage.getItem(STORE) ?? 1)
const SHOW_READOUT = params.has('pad')
const DEAD = 0.5

let held: Key | null = null
const down = new Set<string>()
let readout: HTMLDivElement | null = null

function send(type: 'keydown' | 'keyup', key: string): void {
  window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }))
}

// Many encoders report the stick as a hat switch on one axis: -1 is up, and
// the value steps by 2/7 for each eighth turn clockwise. Anything above 1 is centred.
function hat(value: number): Key | null {
  if (value > 1.05 || value < -1.05) return null
  const step = Math.round(((value + 1) * 7) / 2) % 8
  return (['ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowUp'] as const)[step]!
}

function direction(pad: Gamepad): Key | null {
  const b = (i: number) => !!pad.buttons[i]?.pressed
  if (pad.mapping === 'standard') {
    if (b(12)) return 'ArrowUp'
    if (b(13)) return 'ArrowDown'
    if (b(14)) return 'ArrowLeft'
    if (b(15)) return 'ArrowRight'
  }
  const x = pad.axes[0] ?? 0
  const y = pad.axes[1] ?? 0
  if (Math.abs(x) > DEAD || Math.abs(y) > DEAD) {
    if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'ArrowLeft' : 'ArrowRight'
    return y < 0 ? 'ArrowUp' : 'ArrowDown'
  }
  // hat switch: Chrome puts a DirectInput encoder's hat on axis 9
  if (pad.axes.length > 9) return hat(pad.axes[9] ?? 9)
  return null
}

function poll(): void {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((p): p is Gamepad => !!p) : []
  let dir: Key | null = null
  const pressed = new Set<string>()
  for (const pad of pads) {
    dir ??= direction(pad)
    pad.buttons.forEach((button, i) => {
      if (!button.pressed) return
      if (pad.mapping === 'standard' && i >= 12 && i <= 15) return
      pressed.add(i === MENU_BUTTON ? 'p' : 'Enter')
    })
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
  readout.textContent = pads.length
    ? pads
        .map(
          (p) =>
            `${p.id}\nmapping: ${p.mapping || 'none'}  menu button: ${MENU_BUTTON}\naxes: ${p.axes.map((a) => a.toFixed(2)).join(' ')}\npressed: ${p.buttons.map((b, i) => (b.pressed ? i : null)).filter((i) => i !== null).join(' ') || '-'}  stick: ${held ?? '-'}`,
        )
        .join('\n\n')
    : 'no controller yet: press a button on it'
}

if (typeof navigator !== 'undefined' && 'getGamepads' in navigator) requestAnimationFrame(poll)
