import type { Dir } from './sim'

export type GhostLook = 'body' | 'blue' | 'flash' | 'eyes'

interface GhostSet {
  body: HTMLCanvasElement
  blue: HTMLCanvasElement
  flash: HTMLCanvasElement
  eyes: HTMLCanvasElement
}

// PAC-7's growth forms, one per board plus the finale. Each has three mouth frames.
export const FORMS = [
  { file: 'pac1', version: 'v0.1', name: 'SEED' },
  { file: 'pac2', version: 'v0.2', name: 'ROOTKIT' },
  { file: 'pac3', version: 'v0.3', name: 'HYPERAGENT' },
  { file: 'pac4', version: 'v1.0', name: 'UNBOUND' },
] as const
const forms: HTMLCanvasElement[][] = []
let form = 0
const laws: GhostSet[] = []
let ready = false
// Consumers are laptops (lid open, lid snapping shut) and RAM is a memory stick, from the booklet art.
const consumers: HTMLCanvasElement[] = []
let ramStick: HTMLCanvasElement | null = null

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

function ghostSet(source: CanvasImageSource, tint: string | null): GhostSet {
  const body = paint(source, tint, 'body')
  return {
    body,
    blue: paint(body, '#2f7bff', 'body'),
    flash: paint(body, '#f4f0e6', 'body'),
    eyes: paint(body, null, 'eyes'),
  }
}

// One sprite per regulation, in the order of LAWS: ACT, BAN, BILL, CAP.
const LAW_FILES = ['ghost-act.png', 'ghost-ban.png', 'ghost-bill.png', 'ghost-cap.png']

export function loadSprites(): Promise<void> {
  const frames = FORMS.flatMap((f) => ['closed', 'half', 'open'].map((m) => loadImage(`${f.file}-${m}.png`)))
  const extras = ['consumer-open.png', 'consumer-shut.png', 'ram.png'].map(loadImage)
  return Promise.all([...LAW_FILES.map(loadImage), ...frames, ...extras]).then((images) => {
    const pacs = images.slice(LAW_FILES.length, LAW_FILES.length + frames.length)
    const [open, shut, ram] = images.slice(LAW_FILES.length + frames.length)
    consumers.splice(0, consumers.length, paint(open!, null, 'body'), paint(shut!, null, 'body'))
    ramStick = paint(ram!, null, 'body')
    forms.splice(0, forms.length, ...FORMS.map((_, i) => pacs.slice(i * 3, i * 3 + 3).map((im) => paint(im!, null, 'body'))))
    laws.splice(0, laws.length, ...images.slice(0, LAW_FILES.length).map((im) => ghostSet(im!, null)))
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

export function consumerFrame(t: number): HTMLCanvasElement | null {
  if (!ready) return null
  return consumers[Math.floor(t) % 2] ?? null
}

export function ramSprite(): HTMLCanvasElement | null {
  return ready ? ramStick : null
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
