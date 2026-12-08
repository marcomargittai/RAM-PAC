import type { Dir } from './sim'
import { LAWS } from './levels'

export type GhostLook = 'body' | 'blue' | 'flash' | 'eyes'

interface GhostSet {
  body: HTMLCanvasElement
  blue: HTMLCanvasElement
  flash: HTMLCanvasElement
  eyes: HTMLCanvasElement
}

// The company's builds, one per board plus the ending. Each has three mouth frames.
export const FORMS = [
  { file: 'pac1', version: '2022', name: 'STARTUP' },
  { file: 'pac2', version: '2025', name: 'HYPERSCALER' },
  { file: 'pac3', version: '2027', name: 'CONGLOMERATE' },
  { file: 'pac4', version: '20XX', name: 'THE CLOUD' },
] as const
const forms: HTMLCanvasElement[][] = []
const minis: HTMLCanvasElement[] = []
let form = 0
const laws: GhostSet[] = []
let ready = false
let ramArt: HTMLCanvasElement | null = null

/** The booklet's RAM stick: green board, black chips, gold contacts. */
export function ramSprite(): HTMLCanvasElement | null {
  return ready ? ramArt : null
}

export function spritesReady(): boolean {
  return ready
}

function asset(name: string): string {
  return `${import.meta.env.BASE_URL}sprites/${name}`
}

function loadImage(name: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`sprite failed: ${name}`))
    image.src = asset(name)
  })
}

function hex(color: string): [number, number, number] {
  const value = color.replace('#', '')
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)]
}

function paint(
  source: CanvasImageSource,
  tint: string | null,
  mode: 'body' | 'eyes',
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  const w = (source as HTMLImageElement | HTMLCanvasElement).width || 32
  const h = (source as HTMLImageElement | HTMLCanvasElement).height || 32
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(source, 0, 0)
  const image = ctx.getImageData(0, 0, w, h)
  const data = image.data
  const corner = 0
  const key =
    data[corner + 3]! > 200 &&
    Math.max(data[corner]!, data[corner + 1]!, data[corner + 2]!) -
      Math.min(data[corner]!, data[corner + 1]!, data[corner + 2]!) <
      18
      ? [data[corner]!, data[corner + 1]!, data[corner + 2]!]
      : null
  const tintRgb = tint ? hex(tint) : null
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i]!
    let g = data[i + 1]!
    let b = data[i + 2]!
    let a = data[i + 3]!
    if (key) {
      const spread = Math.max(r, g, b) - Math.min(r, g, b)
      const dist = Math.hypot(r - key[0]!, g - key[1]!, b - key[2]!)
      if (spread < 22 && dist < 38) a = 0
    }
    if (a < 8) {
      data[i + 3] = 0
      continue
    }
    if (mode === 'eyes') {
      const light = Math.min(r, g, b)
      data[i + 3] = light > 190 ? a : 0
      continue
    }
    if (tintRgb) {
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      if (max >= 28 && !(min > 210 && max - min < 28)) {
        const tone = Math.min(1, ((r + g + b) / 3 / 255) * 1.35)
        r = Math.round(tintRgb[0] * tone)
        g = Math.round(tintRgb[1] * tone)
        b = Math.round(tintRgb[2] * tone)
      }
    }
    data[i] = r
    data[i + 1] = g
    data[i + 2] = b
    data[i + 3] = a
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

// Some of the drawn characters have a black edge that vanishes on the dark
// maze; give those a one-pixel rim in their own colour.
function rim(canvas: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const image = ctx.getImageData(0, 0, 32, 32)
  const d = image.data
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < 32 && y < 32 && d[(y * 32 + x) * 4 + 3]! > 8
  const edge: number[] = []
  let dark = 0
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      if (!solid(x, y)) continue
      if (solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1)) continue
      const i = (y * 32 + x) * 4
      edge.push(i)
      if (Math.max(d[i]!, d[i + 1]!, d[i + 2]!) < 60) dark++
    }
  }
  if (dark < edge.length * 0.5) return canvas
  const [r, g, b] = hex(color)
  for (const i of edge) {
    if (Math.max(d[i]!, d[i + 1]!, d[i + 2]!) >= 60) continue
    d[i] = r
    d[i + 1] = g
    d[i + 2] = b
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

function ghostSet(source: CanvasImageSource, tint: string | null, color: string): GhostSet {
  const plain = paint(source, tint, 'body')
  const body = rim(paint(source, tint, 'body'), color)
  return {
    body,
    blue: paint(body, '#2f7bff', 'body'),
    flash: paint(body, '#f4f0e6', 'body'),
    // eaten: only the light parts, without the rim
    eyes: paint(plain, null, 'eyes'),
  }
}

// One sprite per kind of resistance, in the order of LAWS: FBI, PROTEST, LAWYER, AI ACT, JUSTICE.
// Alexandra's ghosts (team OneDrive, Art): the purple ghost in a suit for the
// FBI (the detective is out), a protester, a lawyer, the AI Act on a scroll
// and the judge (JUSTICE).
const LAW_FILES = ['final-ghost1b.png', 'final-ghost2.png', 'final-ghost5.png', 'final-ghost4.png', 'final-ghost3.png']
// The consumers, from the booklet: a laptop whose lid goes open, half, shut, half (Alexandra's 4 fps loop).
const MINI_FILES = ['consumer-open.png', 'consumer-half.png', 'consumer-closed.png']

// The booklet's Infinite Labs: it grows each era, Past (cyan), Present (purple),
// Future (red), and the round red build once nobody stopped it.
const PAC_FILES: string[][] = [1, 2, 3, 4].map((n) => ['closed', 'half', 'open'].map((m) => `era-pac${n}-${m}.png`))

export function loadSprites(): Promise<void> {
  const frames = PAC_FILES.flat().map(loadImage)
  return Promise.all([...LAW_FILES.map(loadImage), ...frames, ...MINI_FILES.map(loadImage), loadImage('ram-booklet.png')]).then((images) => {
    const pacs = images.slice(LAW_FILES.length, LAW_FILES.length + frames.length)
    const rest = images.slice(LAW_FILES.length + frames.length)
    ramArt = paint(rest.pop()!, null, 'body')
    minis.splice(0, minis.length, ...rest.map((im) => paint(im!, null, 'body')))
    forms.splice(0, forms.length, ...FORMS.map((_, i) => pacs.slice(i * 3, i * 3 + 3).map((im) => paint(im!, null, 'body'))))
    laws.splice(0, laws.length, ...images.slice(0, LAW_FILES.length).map((im, i) => ghostSet(im!, null, LAWS[i]?.color ?? '#ffffff')))
    ready = true
  })
}

void loadSprites().catch(() => {
  ready = false
})

export function setPacForm(index: number): void {
  form = Math.max(0, Math.min(FORMS.length - 1, index))
}

export function pacForm(): number {
  return form
}

export function pacFrame(open: number): HTMLCanvasElement | null {
  return pacFrameOf(form, open)
}

export function pacFrameOf(index: number, open: number): HTMLCanvasElement | null {
  if (!ready) return null
  const step = Math.floor(open) % 4
  return forms[index]?.[step === 3 ? 1 : step] ?? null
}

/** A consumer's walk frame: `step` advances the cycle stride, pass, stride, pass (any number, wraps). */
export function miniFrame(step: number): HTMLCanvasElement | null {
  if (!ready) return null
  const i = ((Math.floor(step) % 4) + 4) % 4
  return minis[i === 3 ? 1 : i] ?? null
}

export function lawSprite(index: number, look: GhostLook): HTMLCanvasElement | null {
  if (!ready) return null
  const set = laws[index] ?? laws[index % laws.length]
  return set ? set[look] : null
}

const TURN: Record<Dir, number> = { right: 0, down: 1, left: 2, up: 3 }

export function drawFacing(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  x: number,
  y: number,
  size: number,
  dir: Dir,
  forward: 'right' | 'up',
): void {
  const zero = forward === 'right' ? 0 : 3
  const turns = (TURN[dir] - zero + 4) % 4
  ctx.save()
  ctx.translate(Math.round(x), Math.round(y))
  ctx.rotate((turns * Math.PI) / 2)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(source, Math.round(-size / 2), Math.round(-size / 2), Math.round(size), Math.round(size))
  ctx.restore()
}

/** Ghosts stay upright and only mirror to face left, so their faces never turn over. */
export function drawUpright(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  x: number,
  y: number,
  size: number,
  dir: Dir = 'right',
): void {
  ctx.save()
  ctx.translate(Math.round(x), Math.round(y))
  if (dir === 'left') ctx.scale(-1, 1)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(source, Math.round(-size / 2), Math.round(-size / 2), Math.round(size), Math.round(size))
  ctx.restore()
}
