import { ICE as c } from './config'
import type { IcePatch, Point } from './types'

const tau = 2 * Math.PI

/** Distance from the centre to the edge, as a share of the patch's mean radius. */
function outline(waves: IcePatch['waves'], angle: number) {
  return waves.reduce((sum, { size, phase }, i) => sum + size * Math.cos((i + 2) * angle + phase), 1)
}

function fade(d: number) {
  const u = Math.min(1, Math.max(0, (d - c.solid) / (c.edge - c.solid)))
  return 1 - u * u * (3 - 2 * u)
}

/** How icy the snow is, from 0 to 1. The view and the physics share this shape. */
export function iciness(ice: readonly IcePatch[], s: number, x: number) {
  let most = 0
  for (const p of ice) {
    const ds = s - p.s, dx = x - p.x
    if (Math.abs(ds) > p.length / 2 || Math.abs(dx) > p.width / 2) continue
    const along = (ds * p.cos + dx * p.sin) / p.reach, across = (dx * p.cos - ds * p.sin) / p.span
    most = Math.max(most, fade(Math.hypot(along, across) / outline(p.waves, Math.atan2(across, along))))
  }
  return most
}

// Share of a disc's area that counts as ice, with its soft edge weighted by slipperiness.
const share = (() => {
  let sum = 0
  for (let d = .005; d < c.edge; d += .01) sum += 2 * d * fade(d) * .01
  return sum
})()

function patch(random: () => number, at: Point, area: number, stretch: number): IcePatch {
  const waves = Array.from({ length: 6 }, (_, i) =>
    ({ size: c.wobble * (.45 + .55 * random()) / (i + 2) ** .7, phase: random() * tau }))
  const angle = (random() * 2 - 1) * c.turn
  let square = 0
  for (let i = 0; i < 64; i++) square += outline(waves, i / 64 * tau) ** 2 / 64
  const mean = Math.sqrt(area / (Math.PI * share * square))
  const p = { ...at, waves, cos: Math.cos(angle), sin: Math.sin(angle),
    reach: mean * Math.sqrt(stretch), span: mean / Math.sqrt(stretch), width: 0, length: 0 }
  for (const { s, x } of border(p, c.edge)) {
    p.length = Math.max(p.length, 2 * Math.abs(s - p.s))
    p.width = Math.max(p.width, 2 * Math.abs(x - p.x))
  }
  return p
}

function border(p: IcePatch, d: number) {
  return Array.from({ length: 64 }, (_, i) => {
    const angle = i / 64 * tau, r = d * outline(p.waves, angle)
    const along = r * p.reach * Math.cos(angle), across = r * p.span * Math.sin(angle)
    return { s: p.s + along * p.cos - across * p.sin, x: p.x + along * p.sin + across * p.cos }
  })
}

/**
 * Irregular ice covering as much as a `width` by `length` field, sometimes with smaller patches beside it.
 * Its near edge stays where the field's would, so the clean line past it is as wide. `side` points away from that line.
 */
export function createIce(random: () => number, field: Point & { width: number, length: number }, side: number): IcePatch[] {
  const area = field.width * field.length
  const extra = random() < c.lonely ? 0 : 1 + Math.floor(random() * 3)
  const sizes = Array.from({ length: extra }, () => area * (.04 + .06 * random()))
  const main = patch(random, field, area - sizes.reduce((a, b) => a + b, 0), 1.15 + random() * .75)
  const ice = [main]
  sizes.forEach((size, i) => {
    // Spread the small ones around the far side and the two ends.
    const angle = ((i + random()) / extra - .5) * 2.6
    const small = patch(random, field, size, 1 + random() * .9)
    const away = Math.min(...[main.length, main.width].map((d, j) => d / 2 / Math.max(.01, Math.abs(j ? Math.cos(angle) : Math.sin(angle)))))
    const gap = away + Math.max(small.width, small.length) / 2 * .6 + random()
    small.s += Math.sin(angle) * gap
    small.x += side * Math.cos(angle) * gap
    const limit = (field.length - small.length) / 2 + 1.5
    small.s = Math.min(field.s + limit, Math.max(field.s - limit, small.s))
    ice.push(small)
  })
  const near = Math.min(...ice.flatMap(p => border(p, (c.solid + c.edge) / 2)).map(p => side * p.x))
  const shift = side * field.x - field.width / 2 - near
  for (const p of ice) p.x += side * shift
  return ice
}
