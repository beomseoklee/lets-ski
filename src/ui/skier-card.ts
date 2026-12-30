import { EQUIPMENT_SLOTS, LOOK_PARTS, type Skier } from '../skier'
import { artImage, el } from './dom'
import type { createSkierRenderer } from './skier-renderer'

const width = 608, height = 380
const cache = new Map<string, HTMLCanvasElement>()
const waiting = new Set<SkierPicture>()
let renderer: ReturnType<typeof createSkierRenderer> | undefined
let frame: number | undefined

function canvas() {
  return el('canvas', { attrs: { width: String(width), height: String(height) } })
}

function compose(view: ReturnType<typeof createSkierRenderer>, skier: Skier) {
  const snapshot = canvas()
  const ctx = snapshot.getContext('2d')!
  view.wear(skier.equipped, undefined, skier.look)
  ctx.drawImage(view.still(width, height), 0, 0)

  const radius = Math.round(height * .33), x = width - radius - 20, y = height / 2
  view.wear(skier.equipped, 'face', skier.look)
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, 2 * Math.PI)
  ctx.fillStyle = '#ddecfa'
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.drawImage(view.still(radius * 2, radius * 2), x - radius, y - radius)
  ctx.restore()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 4
  ctx.stroke()
  return snapshot
}

function release() {
  document.removeEventListener('visibilitychange', release)
  renderer?.dispose()
  renderer = undefined
}

function stop() {
  if (frame !== undefined) cancelAnimationFrame(frame)
  frame = undefined
  release()
}

function schedule(create: typeof createSkierRenderer) {
  frame = requestAnimationFrame(() => {
    const { key, skier } = waiting.values().next().value!
    try {
      if (!renderer) {
        renderer = create(el('canvas'))
        document.addEventListener('visibilitychange', release)
      }
      const snapshot = compose(renderer, skier)
      for (const picture of waiting) {
        if (picture.key !== key) continue
        picture.paint(snapshot)
        waiting.delete(picture)
      }
      cache.set(key, snapshot)
      if (cache.size > 12) cache.delete(cache.keys().next().value!)
      if (waiting.size) schedule(create)
      else stop()
    } catch { fail() }
  })
}

function fail() {
  for (const picture of waiting) picture.fallback()
  waiting.clear()
  stop()
}

class SkierPicture extends HTMLElement {
  private readonly surface = canvas()
  skier!: Skier
  key!: string

  connectedCallback() {
    const { look, equipped } = this.skier
    this.key = [...LOOK_PARTS.map(part => look[part]), ...EQUIPMENT_SLOTS.map(slot => equipped[slot])].join('/')
    this.surface.width = width
    this.replaceChildren(this.surface)
    const saved = cache.get(this.key)
    if (saved) {
      try { this.paint(saved) } catch { this.fallback() }
      return
    }
    if (!window.WebGL2RenderingContext) return this.fallback()
    waiting.add(this)
    if (waiting.size === 1) {
      import('./skier-renderer').then(({ createSkierRenderer }) => {
        if (waiting.size && frame === undefined) schedule(createSkierRenderer)
      }).catch(fail)
    }
  }

  disconnectedCallback() {
    if (waiting.delete(this) && !waiting.size) stop()
  }

  paint(source: HTMLCanvasElement) {
    this.surface.getContext('2d')!.drawImage(source, 0, 0)
  }

  fallback() {
    this.replaceChildren(artImage('skiers/player.png', this.skier.name, 'slot-player', { width: 512, height: 768 }))
  }
}
customElements.define('skier-picture', SkierPicture)

export function skierPicture(skier: Skier): HTMLElement {
  const picture = new SkierPicture()
  picture.skier = skier
  picture.setAttribute('aria-hidden', 'true')
  return picture
}
