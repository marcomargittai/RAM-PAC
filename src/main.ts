import { Sfx, type Bed } from './audio'
import { createCrt, curve, type Crt } from './crt'
import { Ending } from './ending'
import { Finale } from './finale'
import { theme } from './palette'
import { boardScale, hidePlayer, tileSize } from './render'
import { INTERLUDE_1, INTERLUDE_2, PROLOGUE, type NewsBeat } from './headlines'
import { cleanName, clearBoard, loadBoard, safeName, saveRecord, thisWeek, type Entry } from './leaderboard'
import { LEVELS } from './levels'
import { NewsPlayer, drawNews } from './news'
import { drawBriefing, drawEntry, drawLeaderboard, lastBriefPac } from './scenes'
import { BOOT_SECONDS, DEV, drawBackdrop, drawScreen, layoutFor, playerOnScreen, snapshot, type Card, type Hit, type HitId, type View } from './screen'
import { createGame, startRun, update, visual, type Dir, type Game } from './sim'
import { drawFacing, pacFrame, setPacForm } from './sprites'
import { Upgrade } from './upgrade'
import { drawTitle } from './title'
import './style.css'
import { allowMenuSetup } from './gamepad'
import { keycap, noteKey, usingPad } from './input'

type Stage =
  | { kind: 'game' }
  | { kind: 'news'; news: NewsPlayer; then: () => void }
  | { kind: 'entry'; escaped: boolean; level: number }
  | { kind: 'board'; mine: Entry | null; from: 'title' | 'run'; ending?: boolean }
  | { kind: 'briefing' }
  | { kind: 'upgrade'; up: Upgrade; then: () => void }
  | { kind: 'finale'; finale: Finale }
  | { kind: 'ending'; ending: Ending }

const TITLE = 'PAC RAM: INFINITE PROFIT'
const game: Game = createGame()
const audio = new Sfx()
const source = document.querySelector<HTMLCanvasElement>('#screen')!
const ctx = source.getContext('2d')!
let crt: Crt | null = createCrt()
let canvas = crt ? crt.canvas : source
if (crt) {
  crt.canvas.setAttribute('aria-hidden', 'true')
  source.replaceWith(crt.canvas)
  crt.canvas.addEventListener('webglcontextlost', () => {
    crt?.canvas.replaceWith(source)
    crt = null
    canvas = source
    listen(canvas)
  })
}
const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
const status = document.querySelector<HTMLElement>('#status')!
const action = document.querySelector<HTMLButtonElement>('#ov-action')!
const muteBtn = document.querySelector<HTMLButtonElement>('#mute')!
const pauseBtn = document.querySelector<HTMLButtonElement>('#pause')!
const nameInput = document.querySelector<HTMLInputElement>('#name-input')!

const held = new Set<Dir>()
const lit = new Set<HitId>()
const padPointers = new Map<number, Dir>()
let lastDir: Dir | null = null
let startEdge = false
let pauseEdge = false
let card: Card | null = null
let cardSig = ''
let hits: Hit[] = []
// Arcade stick navigation: on any screen with buttons the stick moves a
// highlight between them and SELECT presses the highlighted one.
let padFocus = false
let byDefault = false
const NOT_NAVIGABLE = new Set<HitId>(['up', 'down', 'left', 'right', 'credit', 'home', 'mute', 'full', 'pause', 'name'])

function navItems(): Hit[] {
  const seen = new Set<HitId>()
  // during a board, SKIP is the test link's SKIP LEVEL: never a choice for the stick
  const skipHidden = stage.kind === 'game' && !menuOpen
  return hits
    .filter((h) => !NOT_NAVIGABLE.has(h.id) && !(skipHidden && h.id === 'skip') && !seen.has(h.id) && seen.add(h.id))
    .sort((a, b) => (Math.abs(a.y - b.y) > 8 ? a.y - b.y : a.x - b.x))
}

// Screens where the stick picks buttons instead of steering.
function navigating(): boolean {
  if (menuOpen || resetAsk) return true
  if (stage.kind === 'game') return booted && (game.mode === 'title' || game.mode === 'pause' || game.mode === 'lose' || game.mode === 'win' || game.mode === 'dying')
  return stage.kind === 'board' || stage.kind === 'briefing' || stage.kind === 'ending' || stage.kind === 'news' || stage.kind === 'upgrade'
}

// The cabinet's rule: the red button (SELECT) only ever presses the button the
// stick has highlighted, and the blue button (MENU) only ever opens the menu.
// Outside a board (where the pause card is the menu) MENU opens this small one.
let menuOpen = false
// Hidden for players, known to the team: on the HIGH SCORES screen, move the
// stick up, up, down, down, left, right, left, right to be asked whether to
// wipe every saved score on this machine.
const RESET_CODE = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight']
let resetAsk = false
let codeKeys: string[] = []
let menuHits: Hit[] = []

function openMenu(): void {
  if (stage.kind === 'game') {
    if (game.mode === 'play' || game.mode === 'ready' || game.mode === 'pause') pressPause()
    return
  }
  menuOpen = !menuOpen
  hover = null
  padFocus = false
  audio.play('click', 0.4)
}

function goToTitle(): void {
  menuOpen = false
  if (stage.kind === 'ending') {
    finishEnding()
    return
  }
  stage = { kind: 'game' }
  runAgain()
}

function drawMenu(view: View, title = 'MENU', items: Array<[HitId, string]> = [['resume', 'RESUME'], ['menu', 'MAIN MENU']]): void {
  ctx.save()
  ctx.fillStyle = 'rgba(1, 4, 11, 0.82)'
  ctx.fillRect(0, 0, view.width, view.height)
  const s = Math.min(1.4, view.width / 900, view.height / 640)
  const w = 420 * s
  const h = 300 * s
  const x = view.width / 2 - w / 2
  const y = view.height / 2 - h / 2
  ctx.fillStyle = 'rgba(4, 12, 26, 0.96)'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = 'rgba(150, 214, 255, 0.6)'
  ctx.lineWidth = 2
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2)
  ctx.fillStyle = '#ff2d6f'
  ctx.fillRect(x, y, 6, h)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#e2f5ff'
  ctx.font = `700 ${Math.round(34 * s)}px "Share Tech Mono", ui-monospace, monospace`
  ctx.fillText(title, view.width / 2, y + 50 * s)
  menuHits = items.map(([id, text], i) => {
    const bw = 300 * s
    const bh = 60 * s
    const bx = view.width / 2 - bw / 2
    const by = y + 100 * s + i * 84 * s
    const lit = hover === id
    // lit: a tinted fill and a bright edge, never solid white (it blooms over the text)
    ctx.fillStyle = lit ? 'rgba(150, 214, 255, 0.22)' : 'rgba(150, 214, 255, 0.08)'
    ctx.fillRect(bx, by, bw, bh)
    ctx.strokeStyle = lit ? '#e2f5ff' : 'rgba(150, 214, 255, 0.6)'
    ctx.lineWidth = lit ? 3 : 2
    ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2)
    ctx.fillStyle = '#e2f5ff'
    ctx.font = `700 ${Math.round(24 * s)}px "Share Tech Mono", ui-monospace, monospace`
    ctx.fillText(text, bx + bw / 2, by + bh / 2 + 1)
    return { id, x: bx, y: by, w: bw, h: bh }
  })
  ctx.restore()
}

function navigate(key: string): boolean {
  if (!navigating()) return false
  const step = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 0
  if (!step) return false
  const items = navItems()
  if (!items.length) return false
  const at = padFocus && hover ? items.findIndex((h) => h.id === hover) : -1
  const next = at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length
  hover = items[next]!.id
  padFocus = true
  byDefault = false
  audio.play('click', 0.35)
  return true
}

if (import.meta.env.DEV) {
  ;(window as unknown as { __nav: unknown }).__nav = () => ({ hover, padFocus, navigating: navigating(), stage: stage.kind, mode: game.mode, items: navItems().map((h) => h.id) })
  ;(window as unknown as { __game: unknown }).__game = () => game
}

// SELECT on a highlighted button presses it; returns false when nothing is highlighted.
function pressFocused(): boolean {
  if (!padFocus || !hover || !navigating()) return false
  if (!navItems().some((h) => h.id === hover)) {
    padFocus = false
    return false
  }
  const id = hover
  padFocus = false
  hover = null
  press(id)
  return true
}
let hover: HitId | null = null
let pressed: { id: HitId; pointer: number } | null = null
let loadedAt = performance.now()
let booted = calm.matches
let bootEndedAt = booted ? loadedAt : 0
let stage: Stage = { kind: 'game' }
let records: Entry[] = thisWeek(loadBoard())

function refreshBoard(): void {
  records = thisWeek(loadBoard())
}

function keep(entry: Entry): void {
  saveRecord(entry)
  refreshBoard()
}

function leaveBoard(): void {
  if (stage.kind !== 'board') return
  if (stage.from === 'title') stage = { kind: 'game' }
  else runAgain()
}

function openBoard(): void {
  audio.unlock()
  stage = { kind: 'board', mine: null, from: 'title' }
  refreshBoard()
}

let seenPrologue = false
let told = new Set<number>()
// The company's current build: 0 at the start of a run, one more after each era.
let grown = 0
let glitchPulse = 0
let entryName = ''
// The name is picked on five letter wheels, arcade style. Slots 0-4 are the
// wheels, 5 is SAVE RECORD and 6 is DON'T SAVE.
const WHEEL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 '
const NAME_LEN = 5
let wheels: number[] = Array(NAME_LEN).fill(0)
let slot = 0
// START on the briefing: the briefing fades and its Pac-Man flies down to
// where the player starts, so it is clear which one is you.
const FLY_MS = 1100
let flyIn: { x: number; y: number; size: number; at: number } | null = null

function drawFlyIn(view: View, now: number): void {
  if (!flyIn) return
  const p = (now - flyIn.at) / FLY_MS
  if (p >= 1 || stage.kind !== 'game') {
    flyIn = null
    hidePlayer(false)
    return
  }
  hidePlayer(true)
  // the briefing fades away over the first third, its Pac-Man already in flight
  const fade = 1 - Math.min(1, p / 0.35)
  if (fade > 0) {
    ctx.save()
    ctx.globalAlpha = fade
    drawBriefing(ctx, view, true)
    ctx.restore()
  }
  const to = playerOnScreen(game, view)
  const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
  // a little arc on the way down
  const x = flyIn.x + (to.x - flyIn.x) * e
  const y = flyIn.y + (to.y - flyIn.y) * e - Math.sin(Math.PI * e) * 60
  const size = flyIn.size + (to.size - flyIn.size) * e
  const art = pacFrame(now / 100)
  if (!art) return
  ctx.save()
  ctx.shadowColor = '#7ff3e6'
  ctx.shadowBlur = 24 * (1 - e) + 8
  drawFacing(ctx, art, x, y, size, x <= to.x ? 'right' : 'left', 'right')
  ctx.restore()
}

let wheelHold: { key: string; next: number } | null = null

function wheelName(): string {
  return wheels.map((i) => WHEEL[i]).join('').trim()
}

function turnWheel(i: number, step: number): void {
  wheels[i] = (wheels[i]! + step + WHEEL.length) % WHEEL.length
  slot = i
  audio.play('click', 0.35)
}

// Stick and red button on the name screen. Returns true when it used the key.
function entryKey(key: string): boolean {
  const last = NAME_LEN + 1
  if (key === 'ArrowLeft') slot = slot > NAME_LEN ? NAME_LEN - 1 : (slot + last) % (last + 1)
  else if (key === 'ArrowRight') slot = slot >= NAME_LEN ? 0 : slot + 1
  else if (key === 'ArrowUp') {
    if (slot < NAME_LEN) {
      turnWheel(slot, 1)
      return true
    }
    slot = slot === last ? NAME_LEN : NAME_LEN - 1
  } else if (key === 'ArrowDown') {
    if (slot < NAME_LEN) {
      turnWheel(slot, -1)
      return true
    }
    slot = last
  } else if (key === 'Enter' || key === ' ') {
    if (slot < NAME_LEN) slot++
    else {
      saveEntry(slot === last)
      return true
    }
  } else if (key === 'Backspace') slot = Math.max(0, Math.min(slot, NAME_LEN) - 1)
  else if (key.length === 1 && WHEEL.includes(key.toUpperCase()) && slot < NAME_LEN) {
    wheels[slot] = WHEEL.indexOf(key.toUpperCase())
    slot++
  } else return false
  audio.play('click', 0.35)
  return true
}
let lastMode = game.mode
let fullscreenTried = false

const KEY_DIRS: Record<string, Dir> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  a: 'left',
  d: 'right',
  w: 'up',
  s: 'down',
  A: 'left',
  D: 'right',
  W: 'up',
  S: 'down',
}

const PAD: Partial<Record<HitId, Dir>> = { up: 'up', down: 'down', left: 'left', right: 'right' }

function celebrating(): boolean {
  return game.mode === 'cleared' && game.modeTimer > 0
}

function endBoot(): void {
  if (booted) return
  booted = true
  bootEndedAt = performance.now()
}

// The real headlines, before the game and between eras.
function tell(beat: NewsBeat, then: () => void): void {
  audio.unlock()
  stage = {
    kind: 'news',
    then,
    news: new NewsPlayer(beat, {
      // no typing or arrival sounds: the team found them grating
      type: () => {},
      stamp: () => {
        glitchPulse = 0.35
      },
    }),
  }
}

function upgradeTo(to: number, then: () => void): void {
  audio.unlock()
  stage = {
    kind: 'upgrade',
    then,
    up: new Upgrade(grown, to, {
      build: () => audio.play('upgrade', 0.3),
      glitch: () => {
        audio.play('glitch', 0.12)
        glitchPulse = 0.6
      },
      done: () => {
        audio.play('online', 0.85)
        navigator.vibrate?.([30, 30, 60])
      },
    }),
  }
}

function finishUpgrade(): void {
  if (stage.kind !== 'upgrade') return
  grown = stage.up.to
  stage.then()
}

function play(): void {
  stage = { kind: 'game' }
}

function beginRun(): void {
  movedThisRun = false
  if (!seenPrologue) {
    seenPrologue = true
    audio.play('boot', 0.7)
    tell(PROLOGUE, () => {
      stage = { kind: 'briefing' }
    })
    return
  }
  play()
  startEdge = true
}

// After the last era the company eats the board itself, then the glass.
function startFinale(): void {
  const view = currentView()
  const scale = 1.5
  const snap = snapshot(game, view, scale)
  const pos = visual(game.player)
  const b = snap.lay.board
  const k = boardScale(game)
  const t = tileSize()
  const start = { x: b.x + (pos.x * t + t / 2) * k, y: b.y + (pos.y * t + t / 2) * k }
  document.title = 'PAC RAM IS STILL HUNGRY'
  stage = {
    kind: 'finale',
    finale: new Finale(snap.canvas, snap.lay, scale, start, {
      chomp: () => {
        audio.chomp()
        navigator.vibrate?.(8)
      },
      caption: () => {},
      shatter: () => {
        audio.play('shatter', 0.35)
        navigator.vibrate?.([60, 40, 120])
      },
      glitch: () => audio.play('glitch', 0.12),
      rumble: () => {
        audio.play('rumble', 0.9)
        navigator.vibrate?.([40, 60, 40, 60, 120])
      },
    }),
  }
}

function drawFinale(finale: Finale, view: View): void {
  ctx.save()
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, view.width, view.height)
  drawBackdrop(ctx, view, theme(true, 2))
  const lay = layoutFor(view)
  ctx.translate(lay.ox, lay.oy)
  ctx.scale(lay.s, lay.s)
  finale.draw(ctx, view.time)
  ctx.restore()
}

function startEnding(): void {
  document.title = 'INFINITE PROFIT'
  stage = {
    kind: 'ending',
    ending: new Ending(
      { score: game.score, ramYou: game.totalYou, ramThem: game.totalThem, minisEaten: game.minisEaten, lawsDisabled: game.lawsEaten },
      {
        type: () => {},
        stamp: () => audio.play('click', 0.35),
        alarm: () => {
          audio.play('alarm', 0.3)
          navigator.vibrate?.([80, 40, 200])
        },
        hum: () => audio.play('rumble', 0.6),
        click: () => audio.play('click', 0.5),
      },
    ),
  }
}

// The ending's last screen is the conclusion, with its own Play again, so a
// win goes straight back into a new run. The run is still kept on the board.
function finishEnding(): void {
  document.title = TITLE
  // the run goes on the board under a name the player picks
  const level = endedByLoss ? game.levelIndex : LEVELS.length
  const escaped = !endedByLoss
  endedByLoss = false
  if (savedBeforeEnding) {
    // the score was already saved before the ending: back to the board
    stage = { kind: 'board', mine: savedBeforeEnding, from: 'run' }
    savedBeforeEnding = null
    refreshBoard()
    return
  }
  openEntry(escaped, level)
}

// Out of lives, the player can still watch the ending: the company is rebuilt
// into its last form and eats the screen, so the message gets across anyway.
let endedByLoss = false
let savedBeforeEnding: Entry | null = null
function endAfterLoss(): void {
  if (stage.kind === 'board' && stage.ending) {
    savedBeforeEnding = stage.mine
    stage = { kind: 'game' }
  }
  if (stage.kind !== 'game' || game.mode !== 'lose') return
  endedByLoss = true
  game.mode = 'win' // direct() takes it from here: upgrade, finale, ending
}

function openEntry(escaped: boolean, level: number): void {
  // start from the last name used here, else AAAAA
  const last = entryName.padEnd(NAME_LEN, ' ').slice(0, NAME_LEN)
  wheels = [...last].map((c) => Math.max(0, WHEEL.indexOf(c)))
  if (!entryName) wheels.fill(0)
  slot = 0
  stage = { kind: 'entry', escaped, level }
}

// A letter typed while the name field is not focused would be lost, so it is
// added by hand as the field takes focus.
function typeIntoName(key: string): void {
  if (document.activeElement === nameInput) return
  entryName = cleanName(entryName + key)
  focusName()
}

function focusName(): void {
  nameInput.value = entryName
  nameInput.focus({ preventScroll: true })
}

function saveEntry(skip: boolean): void {
  if (stage.kind !== 'entry') return
  let mine: Entry | null = null
  if (!skip) {
    mine = {
      name: safeName(cleanName(entryName = wheelName())) || 'ANON',
      score: game.score,
      level: stage.level,
      escaped: stage.escaped,
      at: Date.now(),
    }
    keep(mine)
  } else refreshBoard()
  nameInput.blur()
  // saved straight from the out-of-lives popup: the ending can still be seen
  stage = { kind: 'board', mine, from: 'run', ending: game.mode === 'lose' }
}

// After a run (won or lost) the game starts over completely: back to the
// title, and the next START plays the intro news and the how-to-play again.
function runAgain(): void {
  document.title = TITLE
  told = new Set()
  grown = 0
  endedByLoss = false
  seenPrologue = false
  startRun(game)
  game.mode = 'title'
  play()
}

function pressStart(): void {
  audio.unlock()
  if (!booted) {
    endBoot()
    return
  }
  if (stage.kind === 'news') {
    stage.news.advance()
    return
  }
  if (stage.kind === 'upgrade') {
    if (stage.up.canContinue) finishUpgrade()
    return
  }
  if (stage.kind === 'entry') {
    saveEntry(false)
    return
  }
  if (stage.kind === 'ending') {
    stage.ending.advance()
    return
  }
  if (stage.kind === 'board') {
    leaveBoard()
    return
  }
  if (stage.kind === 'briefing') {
    // the Pac-Man on the YOU card shrinks down onto its spot on the board
    flyIn = { ...lastBriefPac(), at: performance.now() }
    hidePlayer(true)
    play()
    startEdge = true
    return
  }
  if (celebrating()) {
    game.modeTimer = 0
    return
  }
  if (game.mode === 'title') {
    enterFullscreen()
    beginRun()
    return
  }
  if (game.mode === 'lose') {
    openEntry(false, game.levelIndex)
    return
  }
  startEdge = true
}

function skipAhead(): void {
  audio.unlock()
  if (stage.kind === 'news') {
    stage.news.skip()
    return
  }
  if (stage.kind === 'upgrade') {
    finishUpgrade()
    return
  }
  if (stage.kind === 'entry') {
    saveEntry(true)
    return
  }
  if (stage.kind !== 'game' || !DEV) return
  if (game.mode === 'pause') game.mode = 'play'
  if (game.mode === 'ready' || game.mode === 'play' || game.mode === 'dying') {
    game.mode = 'play'
    game.dots = []
    return
  }
  if (celebrating()) {
    game.modeTimer = 0
    return
  }
  pressStart()
}

function pressPause(): void {
  audio.unlock()
  if (stage.kind === 'game') pauseEdge = true
}

function toggleMute(): void {
  audio.unlock()
  audio.toggle()
  muteBtn.textContent = audio.muted ? 'Sound off' : 'Sound on'
}

function press(id: HitId): void {
  audio.unlock()
  audio.play('click', 0.5)
  if (resetAsk) {
    resetAsk = false
    if (id === 'yes') {
      clearBoard()
      refreshBoard()
      toast = { text: 'ALL SCORES DELETED', until: performance.now() + 2500 }
    }
    return
  }
  if (menuOpen) {
    if (id === 'resume') menuOpen = false
    else if (id === 'menu') goToTitle()
    return
  }
  if (stage.kind === 'ending') {
    stage.ending.press(id)
    return
  }
  if (id === 'pause') pressPause()
  else if (id === 'mute') toggleMute()
  else if (id === 'full') toggleFullscreen()
  else if (id === 'menu') quitToTitle()
  else if (id === 'board') openBoard()
  else if (id === 'action') pressStart()
  else if (id === 'skip') skipAhead()
  else if (id === 'save') {
    if (stage.kind === 'game' && game.mode === 'lose') openEntry(false, game.levelIndex)
    else saveEntry(false)
  }
  else if (id === 'finale') endAfterLoss()
  else if (id === 'again') {
    if (stage.kind === 'board') leaveBoard()
    else runAgain()
  } else if (id.startsWith('wheel')) turnWheel(Number(id[5]), id.endsWith('u') ? 1 : -1)
  else if (id === 'name') focusName()
}

function steer(dir: Dir): void {
  noteMove()
  held.add(dir)
  lastDir = dir
}

function release(dir: Dir): void {
  held.delete(dir)
  if (lastDir === dir) lastDir = [...held].at(-1) ?? null
}

nameInput.addEventListener('input', () => {
  entryName = cleanName(nameInput.value)
  if (nameInput.value !== entryName) nameInput.value = entryName
})
nameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault()
    saveEntry(false)
  }
  event.stopPropagation()
})

// A short message drawn over everything, for things like the fullscreen tip.
let toast: { text: string; until: number } | null = null

function showToast(text: string, seconds = 4): void {
  toast = { text, until: performance.now() + seconds * 1000 }
}

// The button the arcade stick is on: a pulsing pink frame with a pointer, big
// enough to read from across the room.
// With the cabinet's stick there is always a framed button, so SELECT presses
// exactly what the player sees (it never skips ahead past an unseen default).
// Nothing is highlighted until the stick moves, so pressing a button at
// random never does anything. A highlight whose button went away is dropped.
// Something is always highlighted: the option most players want, so a single
// press of SELECT goes on. The stick moves the highlight from there.
const DEFAULT_FOCUS: HitId[] = ['resume', 'finale', 'save', 'action', 'yes', 'save', 'again', 'skip']
let focusScreen = ''
function autoFocus(): void {
  // a new screen starts from its own best option, not the last one picked
  const screen = `${stage.kind}:${game.mode}:${menuOpen}:${resetAsk}`
  if (screen !== focusScreen) {
    focusScreen = screen
    if (padFocus || byDefault) hover = null
    byDefault = true
  }
  if (!navigating()) return
  const items = navItems()
  if (!items.length) return
  // keep the player's own pick; a default one follows the best option as
  // buttons appear (CONTINUE once an animation has finished, say)
  if (hover && !byDefault && items.some((h) => h.id === hover)) {
    padFocus = true
    return
  }
  byDefault = true
  hover = (DEFAULT_FOCUS.map((id) => items.find((h) => h.id === id)).find(Boolean) ?? items[0]!).id
  padFocus = true
}

function drawPadFocus(): void {
  autoFocus()
  if (!padFocus || !hover || !navigating()) return
  const h = hits.find((hit) => hit.id === hover)
  if (!h) return
  const pulse = 0.55 + 0.45 * Math.sin(performance.now() / 160)
  ctx.save()
  ctx.strokeStyle = '#ff3fd2'
  ctx.shadowColor = '#ff3fd2'
  ctx.shadowBlur = 10 + 10 * pulse
  ctx.lineWidth = 4
  ctx.globalAlpha = 0.6 + 0.4 * pulse
  ctx.strokeRect(h.x - 6, h.y - 6, h.w + 12, h.h + 12)
  ctx.restore()
  // the red button beside it: this is what SELECT presses
  const r = Math.max(13, Math.min(22, h.h * 0.42))
  const cy = h.y + h.h / 2
  // beside it where there is room, else just inside its right end
  const free = (x: number) =>
    x - r > 4 && x + r < ctx.canvas.width - 4 &&
    !hits.some((o) => o !== h && x + r > o.x && x - r < o.x + o.w && cy + r > o.y && cy - r < o.y + o.h)
  const right = h.x + h.w + 16 + r
  const left = h.x - 16 - r
  if (usingPad()) {
    const bx = free(right) ? right : free(left) ? left : h.x + h.w - r - 10
    arcadeButton(ctx, bx, cy, r, '#ff2a3a', 0.7 + 0.3 * pulse)
    return
  }
  // on the keyboard: the ENTER key instead
  const kh = r * 1.7
  const half = kh * 1.6
  const kx = free(h.x + h.w + 16 + half) ? h.x + h.w + 16 + half : free(h.x - 16 - half) ? h.x - 16 - half : h.x + h.w - half - 10
  keycap(ctx, kx, cy, 'ENTER', kh, 0.6 + 0.4 * pulse)
}

// A lit arcade button seen from above, like the ones on the cabinet.
function arcadeButton(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, glow = 1): void {
  c.save()
  c.shadowColor = color
  c.shadowBlur = r * 0.9 * glow
  c.fillStyle = '#0b0b0e'
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fill()
  c.shadowBlur = 0
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, r * 0.78, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = 'rgba(255, 255, 255, 0.45)'
  c.beginPath()
  c.arc(x - r * 0.25, y - r * 0.28, r * 0.24, 0, Math.PI * 2)
  c.fill()
  c.restore()
}

// Always in the corner once the game is running: the blue button is MENU.
function drawMenuLegend(view: View): void {
  if (!booted || (stage.kind === 'game' && game.mode === 'title') || menuOpen || resetAsk) return
  const s = Math.max(14, Math.min(20, view.width / 60))
  const x = 14 + s
  const y = view.height - 12 - s
  const pad = usingPad()
  const kw = pad ? 0 : keycap(ctx, x - s + s * 1.4, y, 'ESC', s * 1.8, 0.7)
  if (pad) arcadeButton(ctx, x, y, s, '#2a5bff', 0.8)
  ctx.save()
  ctx.font = `${Math.round(s * 0.95)}px "Share Tech Mono", ui-monospace, monospace`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(190, 214, 255, 0.85)'
  ctx.fillText('MENU', pad ? x + s + 8 : x - s + kw + 10, y + 1)
  ctx.restore()
}

function drawToast(view: View): void {
  if (!toast) return
  const left = (toast.until - performance.now()) / 1000
  if (left <= 0) {
    toast = null
    return
  }
  ctx.save()
  ctx.globalAlpha = Math.min(1, left * 2)
  const size = Math.max(14, Math.min(20, view.width / 32))
  ctx.font = `${size}px "Share Tech Mono", ui-monospace, monospace`
  const w = Math.min(view.width - 24, ctx.measureText(toast.text).width + 40)
  const x = view.width / 2 - w / 2
  const y = size * 1.6
  ctx.fillStyle = 'rgba(1, 4, 11, 0.92)'
  ctx.fillRect(x, y, w, size * 2.4)
  ctx.fillStyle = '#ff2d6f'
  ctx.fillRect(x, y, 4, size * 2.4)
  ctx.fillStyle = '#e2f5ff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(toast.text, view.width / 2 + 2, y + size * 1.2, w - 24)
  ctx.restore()
}

// Starting a run goes fullscreen where the browser allows it.
function enterFullscreen(): void {
  const el = document.documentElement
  if (document.fullscreenElement || !el.requestFullscreen) return
  void el.requestFullscreen().catch(() => {})
}

// From the pause card back to the title screen; the run is abandoned.
function quitToTitle(): void {
  if (stage.kind !== 'game') return
  told = new Set()
  seenPrologue = false
  grown = 0
  startRun(game)
  game.mode = 'title'
}

function toggleFullscreen(): void {
  audio.unlock()
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => {})
    return
  }
  const el = document.documentElement
  if (el.requestFullscreen) {
    void el.requestFullscreen().catch(() => showToast('Your browser blocked fullscreen. Try F11 (Windows) or Ctrl+Cmd+F (Mac).'))
  } else {
    showToast('For fullscreen: tap Share, then “Add to Home Screen”.', 6)
  }
}

function goFullscreen(): void {
  if (fullscreenTried || document.fullscreenElement || !document.documentElement.requestFullscreen) return
  fullscreenTried = true
  void document.documentElement.requestFullscreen().catch(() => {})
}

// SELECT (red, Enter, Space) presses the highlighted button and nothing else.
// MENU (blue, Escape) opens the menu and nothing else.
window.addEventListener('keydown', (event) => {
  noteKey(event)
  const select = event.key === 'Enter' || event.key === ' '
  if (event.key === 'Escape') {
    event.preventDefault()
    if (resetAsk) resetAsk = false
    else if (!event.repeat && booted) openMenu()
    return
  }
  if (stage.kind === 'board' && !resetAsk && !menuOpen && event.key.startsWith('Arrow') && !event.repeat) {
    codeKeys = [...codeKeys, event.key].slice(-RESET_CODE.length)
    if (codeKeys.join() === RESET_CODE.join()) {
      codeKeys = []
      resetAsk = true
      hover = null
      event.preventDefault()
      return
    }
  }
  if (stage.kind === 'entry' && !menuOpen) {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) return
    if (entryKey(event.key)) {
      event.preventDefault()
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') wheelHold = { key: event.key, next: performance.now() + 380 }
    }
    return
  }
  if (navigate(event.key)) {
    event.preventDefault()
    return
  }
  if (select) {
    event.preventDefault()
    if (event.repeat) return
    if (pressFocused()) return
    if (!booted) endBoot()
    return
  }
  if (menuOpen) return
  if (stage.kind === 'ending') {
    if (event.key === 'm' || event.key === 'M') toggleMute()
    else if (event.key === 'f' || event.key === 'F') toggleFullscreen()
    return
  }
  if (stage.kind === 'entry') {
    if (event.key.length === 1 && document.activeElement !== nameInput) {
      event.preventDefault()
      typeIntoName(event.key)
    }
    return
  }
  const dir = KEY_DIRS[event.key]
  if (dir) {
    event.preventDefault()
    audio.unlock()
    steer(dir)
  } else if (event.key === 'p' || event.key === 'P') {
    event.preventDefault()
    pressPause()
  } else if (event.key === 'm' || event.key === 'M') {
    toggleMute()
  } else if (event.key === 'f' || event.key === 'F') {
    toggleFullscreen()
  } else if (event.key === ']') {
    event.preventDefault()
    if (event.repeat) return
    skipAhead()
  }
})

allowMenuSetup(() => booted && stage.kind === 'game' && game.mode === 'title')

window.addEventListener('keyup', (event) => {
  if (wheelHold?.key === event.key) wheelHold = null
  const dir = KEY_DIRS[event.key]
  if (dir) release(dir)
})

action.addEventListener('click', pressStart)
document.querySelector<HTMLButtonElement>('#skip')?.addEventListener('click', skipAhead)
pauseBtn.addEventListener('click', pressPause)
muteBtn.addEventListener('click', toggleMute)

function flatNow(): number {
  return stage.kind === 'ending' ? stage.ending.flat : 0
}

// Pointer positions go through the same curve as the tube, so a tap lands on
// the button the player sees, not the one under the flat canvas.
function hitAt(event: PointerEvent): HitId | null {
  const box = canvas.getBoundingClientRect()
  let x = event.clientX - box.left
  let y = event.clientY - box.top
  if (crt && flatNow() < 0.5) {
    const p = curve(x / box.width, y / box.height)
    x = p.u * box.width
    y = p.v * box.height
  }
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i]!
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h.id
  }
  return null
}

// Swipes steer as soon as the finger has moved far enough, and keep steering
// while it moves, so a finger can stay on the glass and carve turns.
const SWIPE = 22
let swipeX = 0
let swipeY = 0
let swiping = -1
let swiped = false

// How to move is shown over the board at the start of every run (keys on a
// computer, a swipe on a phone) until the player steers for the first time.
let movedThisRun = false

function noteMove(): void {
  if (stage.kind === 'game' && (game.mode === 'play' || game.mode === 'ready')) movedThisRun = true
}

function swipeTo(dx: number, dy: number): void {
  noteMove()
  const dir: Dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
  held.clear()
  held.add(dir)
  lastDir = dir
}

function listen(target: HTMLCanvasElement): void {
  target.addEventListener('pointerdown', (event) => {
    audio.unlock()
    if (stage.kind === 'ending' || stage.kind === 'finale') goFullscreen()
    if (!booted) {
      endBoot()
      return
    }
    const id = hitAt(event)
    const dir = id ? PAD[id] : undefined
    target.setPointerCapture(event.pointerId)
    if (dir && id) {
      event.preventDefault()
      padPointers.set(event.pointerId, dir)
      lit.add(id)
      steer(dir)
    } else if (id) {
      pressed = { id, pointer: event.pointerId }
      lit.add(id)
    } else {
      swiping = event.pointerId
      swiped = false
      swipeX = event.clientX
      swipeY = event.clientY
    }
  })
  target.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse' && swiping === -1) {
      hover = hitAt(event)
      padFocus = false
      byDefault = false
    }
    if (swiping !== event.pointerId) return
    const dx = event.clientX - swipeX
    const dy = event.clientY - swipeY
    if (Math.hypot(dx, dy) < SWIPE) return
    swipeTo(dx, dy)
    swiped = true
    swipeX = event.clientX
    swipeY = event.clientY
  })
  const finish = (event: PointerEvent, cancel: boolean) => {
    const dir = padPointers.get(event.pointerId)
    if (dir) {
      padPointers.delete(event.pointerId)
      lit.delete(dir as HitId)
      release(dir)
      return
    }
    if (pressed && pressed.pointer === event.pointerId) {
      lit.delete(pressed.id)
      if (!cancel && hitAt(event) === pressed.id) press(pressed.id)
      pressed = null
      return
    }
    if (swiping !== event.pointerId) return
    swiping = -1
    if (cancel) return
    if (!swiped) {
      const dx = event.clientX - swipeX
      const dy = event.clientY - swipeY
      if (Math.hypot(dx, dy) >= SWIPE * 0.6) swipeTo(dx, dy)
      else if (stage.kind === 'news' || stage.kind === 'upgrade' || stage.kind === 'ending') pressStart()
    }
  }
  target.addEventListener('pointerup', (event) => finish(event, false))
  target.addEventListener('pointercancel', (event) => finish(event, true))
  target.addEventListener('pointerleave', () => {
    hover = null
  })
}

listen(canvas)

function size(target: HTMLCanvasElement, w: number, h: number): void {
  if (target.width !== w) target.width = w
  if (target.height !== h) target.height = h
}

function fit(): { w: number; h: number; out: number } {
  const w = window.innerWidth
  const h = window.innerHeight
  const dpr = window.devicePixelRatio || 1
  const area = w * h
  const src = crt ? Math.min(dpr, 1.75, Math.sqrt(3_000_000 / area)) : Math.min(dpr, 2)
  const out = Math.min(dpr, 2, Math.sqrt(4_000_000 / area))
  size(source, Math.round(w * src), Math.round(h * src))
  if (crt) size(crt.canvas, Math.round(w * out), Math.round(h * out))
  canvas.style.width = `${w}px`
  canvas.style.height = `${h}px`
  ctx.setTransform(source.width / w, 0, 0, source.height / h, 0, 0)
  return { w, h, out }
}

function cardFor(): Card | null {
  if (celebrating()) return null
  const level = LEVELS[game.levelIndex]
  if (game.mode === 'pause') {
    return { mode: 'pause', kicker: 'Board meeting', title: level?.name ?? 'Paused', body: 'The resistance is waiting.', action: 'Resume' }
  }
  if (game.mode === 'cleared') {
    return { mode: 'cleared', kicker: level?.years ?? '', title: 'Market cornered.', body: 'The next era is opening.', action: 'Next era' }
  }
  if (game.mode === 'lose') {
    return {
      mode: 'lose',
      kicker: 'Out of lives',
      title: 'Stopped',
      body: 'The resistance held. In the real world that fight is still going on, and it is not decided yet.',
      action: 'Sign the books',
    }
  }
  return null
}

function syncCard(): void {
  card = stage.kind === 'game' ? cardFor() : null
  const sig = card ? `${card.mode}:${card.title}` : stage.kind
  if (sig === cardSig) return
  cardSig = sig
  status.textContent = card ? `${card.kicker}. ${card.title}. ${card.body}` : ''
  action.hidden = !card
  action.textContent = card?.action ?? ''
  pauseBtn.textContent = game.mode === 'pause' ? 'Resume' : 'Pause'
}

function currentView(): View {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    touch: window.matchMedia('(pointer: coarse)').matches,
    muted: audio.muted,
    full: !!document.fullscreenElement,
    hint: !movedThisRun,
    hover,
    held: lit,
    card,
    records,
    boot: booted ? -1 : (performance.now() - loadedAt) / 1000,
    time: performance.now() / 1000,
  }
}

// Between eras: the company grows, then the news. After the last era, the ending.
function direct(): void {
  if (stage.kind !== 'game') return
  if (game.mode === 'cleared' && game.modeTimer <= 0 && game.levelIndex < LEVELS.length - 1 && !told.has(game.levelIndex)) {
    told.add(game.levelIndex)
    const beat = game.levelIndex === 0 ? INTERLUDE_1 : INTERLUDE_2
    upgradeTo(game.levelIndex + 1, () =>
      tell(beat, () => {
        play()
        startEdge = true
      }),
    )
  }
  if (game.mode === 'win' && lastMode !== 'win') {
    upgradeTo(3, () => startFinale())
  }
  lastMode = game.mode
}

// Pixel cursors inside the game. When the ending pretends to be the real
// computer, the real system cursor comes back.
const CURSOR_ART = {
  arrow: `url(${import.meta.env.BASE_URL}cursors/arrow.png) 2 2, default`,
  pointer: `url(${import.meta.env.BASE_URL}cursors/pointer.png) 2 2, pointer`,
}
let cursorNow = ''

// The mouse pointer hides itself when the mouse rests for a moment, and at
// once when the stick or a button is used: on the cabinet nobody needs it.
const CURSOR_IDLE_MS = 2500
let pointerMovedAt = performance.now()
window.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'mouse') pointerMovedAt = performance.now()
})
window.addEventListener('pointerdown', () => {
  pointerMovedAt = performance.now()
})
window.addEventListener('keydown', () => {
  pointerMovedAt = -Infinity
})

function cursorFor(): string {
  if (performance.now() - pointerMovedAt > CURSOR_IDLE_MS) return 'none'
  if (flatNow() > 0.5) return hover ? 'pointer' : 'default'
  return hover ? CURSOR_ART.pointer : CURSOR_ART.arrow
}

function bedFor(): Bed {
  if (stage.kind === 'ending') return stage.ending.bed
  if (stage.kind === 'finale') return stage.finale.bed
  if (stage.kind === 'news') return 'tense'
  if (stage.kind === 'game' && (game.mode === 'play' || game.mode === 'ready' || game.mode === 'cleared' || game.mode === 'dying' || game.mode === 'pause'))
    return game.levelIndex === 0 ? 'play' : game.levelIndex === 1 ? 'play2' : 'play3'
  return 'menu'
}

let last = performance.now()

function frame(now: number): void {
  // the story waits while the menu is open
  const realDt = Math.min(0.05, (now - last) / 1000)
  const dt = menuOpen ? 0 : realDt
  last = now
  if (!booted && now - loadedAt > BOOT_SECONDS * 1000) endBoot()
  let events = null
  if (booted && stage.kind === 'game') {
    events = update(game, dt, { dir: lastDir, start: startEdge, pause: pauseEdge })
    direct()
  }
  startEdge = false
  pauseEdge = false
  glitchPulse = Math.max(0, glitchPulse - dt * 2.5)

  if (stage.kind === 'news') {
    const n = stage.news
    n.update(dt)
    if (n.done) stage.then()
  } else if (stage.kind === 'upgrade') {
    // no auto-advance: the player continues with the button or Enter
    stage.up.update(dt)
  } else if (stage.kind === 'finale') {
    const f = stage.finale
    f.update(dt, lastDir)
    game.score += f.gained
    f.gained = 0
    if (f.done) startEnding()
  } else if (stage.kind === 'ending') {
    stage.ending.update(dt)
    if (stage.ending.done) finishEnding()
  }

  setPacForm(stage.kind === 'game' && game.mode === 'title' ? 0 : grown)
  const cursor = cursorFor()
  if (cursor !== cursorNow) {
    cursorNow = cursor
    canvas.style.cursor = cursor
  }
  syncCard()
  const view = fit()
  const v = currentView()
  if (stage.kind === 'news') hits = drawNews(ctx, v, stage.news)
  else if (stage.kind === 'entry') {
    // holding the stick up or down keeps the wheel turning
    if (wheelHold && now >= wheelHold.next && slot < NAME_LEN) {
      turnWheel(slot, wheelHold.key === 'ArrowUp' ? 1 : -1)
      wheelHold.next = now + 90
    }
    hits = drawEntry(ctx, v, { score: game.score, level: stage.level, escaped: stage.escaped, wheels, slot, alphabet: WHEEL })
  } else if (stage.kind === 'board') {
    hits = drawLeaderboard(ctx, v, { records, mine: stage.mine, global: false, online: false, loading: false, from: stage.from, ending: !!stage.ending })
  } else if (stage.kind === 'briefing') hits = drawBriefing(ctx, v)
  else if (stage.kind === 'upgrade') hits = stage.up.draw(ctx, v)
  else if (stage.kind === 'finale') {
    drawFinale(stage.finale, v)
    hits = []
  } else if (stage.kind === 'ending') hits = stage.ending.draw(ctx, v)
  else if (booted && game.mode === 'title') hits = drawTitle(ctx, v, 0)
  else hits = drawScreen(ctx, game, v)
  drawFlyIn(v, now)
  if (stage.kind !== 'board') resetAsk = false
  if (resetAsk) {
    drawMenu(v, 'DELETE ALL SCORES?', [['resume', 'NO, KEEP THEM'], ['yes', 'YES, DELETE ALL']])
    hits = menuHits
  } else if (menuOpen) {
    drawMenu(v)
    hits = menuHits
  }
  drawMenuLegend(v)
  drawToast(v)
  drawPadFocus()

  const sinceBoot = booted ? (now - bootEndedAt) / 1000 : 1
  const stageGlitch = stage.kind === 'ending' ? stage.ending.glitch : stage.kind === 'finale' ? stage.finale.glitch : stage.kind === 'upgrade' ? stage.up.glitch : 0
  const bootPower = calm.matches ? 1 : Math.min(1, (now - loadedAt) / 600)
  crt?.draw(source, {
    time: now / 1000,
    dt: realDt,
    surge: (game.surge > 0 && stage.kind === 'game') || stage.kind === 'finale' ? 1 : 0,
    glitch: Math.min(1, game.shake / 14 + (game.mode === 'dying' ? 0.2 : 0) + Math.max(0, 0.6 - sinceBoot) + glitchPulse + stageGlitch),
    flash: stage.kind === 'game' ? game.flash : 0,
    power: Math.min(bootPower, stage.kind === 'ending' ? stage.ending.power : stage.kind === 'finale' ? stage.finale.power : 1),
    motion: calm.matches ? 0 : 1,
    cell: Math.max(2, view.out * Math.min(3, Math.max(1.5, Math.min(view.w, view.h) / 300))),
    flat: flatNow(),
  })

  const hunting = stage.kind === 'game' && game.mode === 'play' && game.ghosts.some((g) => g.state === 'chase')
  audio.frame(dt, { bed: bedFor(), hunting, surge: game.surge > 0 && stage.kind === 'game', stream: false })
  if (events) {
    if (events.ateRam) audio.ram()
    if (events.surgeStarted) audio.surge()
    if (events.repealed) audio.repeal()
    if (events.ateMini) audio.play('chomp', 0.8)
    if (events.died) audio.death()
    if (events.cleared) audio.clear()
    if (events.won) audio.win()
  }
  requestAnimationFrame(frame)
}

// iOS only counts touchend, click and keys as gestures that may start audio,
// not the touchstart behind a swipe, so every one of them tries to wake it.
for (const type of ['touchend', 'click', 'keydown'] as const) window.addEventListener(type, () => audio.unlock(), { capture: true, passive: true })
// The game is only heard while its tab is on screen.
document.addEventListener('visibilitychange', () => audio.setAway(document.visibilityState !== 'visible'))
window.addEventListener('pagehide', () => audio.setAway(true))
window.addEventListener('pageshow', () => audio.setAway(document.visibilityState !== 'visible'))
void document.fonts?.load('16px "VT323"')
void document.fonts?.load('italic 900 32px "Orbitron"')
void document.fonts?.load('600 16px "Chakra Petch"')
void document.fonts?.load('16px "Share Tech Mono"')
requestAnimationFrame(frame)
