import type { SkierClass } from '../skier'
import { CLASSES, OPPONENTS, START_SPACING, TERRAIN as t } from './config'
import { createRng } from './rng'
import type { Course, Obstacle, Point } from './types'

export function distanceToSegment(p: Point, a: Point, b: Point) {
  const ds = b.s - a.s
  const dx = b.x - a.x
  const fraction = ((p.s - a.s) * ds + (p.x - a.x) * dx) / (ds * ds + dx * dx || 1)
  const u = Math.max(0, Math.min(1, fraction))
  return Math.hypot(p.s - a.s - u * ds, p.x - a.x - u * dx)
}

export const startLanes: readonly number[] = Array.from({ length: OPPONENTS + 1 }, (_, i) =>
  (i - OPPONENTS / 2) * START_SPACING)

export function generateCourse(skierClass: SkierClass, seed: number): Course {
  const c = CLASSES[skierClass]
  const { length, slope, halfWidth } = c
  const random = createRng(seed)
  const phase = random() * Math.PI * 2
  const center = (s: number) => c.bend * (Math.sin(phase + s * Math.PI * 2 / t.wavelength) - Math.sin(phase))
  const side = () => random() < .5 ? -1 : 1
  const first = side()
  const gates = Array.from({ length: c.gateCount }, (_, i) => {
    const s = length * (i + 1) / (c.gateCount + 1)
    return { s, x: center(s) + first * (i % 2 ? -1 : 1) * c.gateOffset, width: c.gateWidth }
  })
  const starts = startLanes.map(x => ({ s: 0, x: center(0) + x }))
  const line = [...gates, { s: length, x: center(length) }]
  // One hazard per longitudinal band, with room at both ends of each band.
  function station(i: number, count: number, radius: number) {
    const band = (length - 2 * t.clear) / count
    return t.clear + i * band + radius + random() * (band - 2 * radius)
  }
  const obstacles = Array.from({ length: c.obstacleCount }, (_, i): Obstacle => {
    const s = station(i, c.obstacleCount, t.maxRadius)
    const radius = t.minRadius + random() * (t.maxRadius - t.minRadius)
    const kind = random() < t.treeChance ? 'tree' : 'rock'
    const edge = halfWidth - radius
    // Try both edges as guaranteed fallbacks if the random sample is crowded.
    const sign = side()
    for (const offset of [sign * random() * edge, sign * edge, -sign * edge]) {
      const p = { s, x: center(s) + offset }
      const margin = radius + t.clearance
      const clear = starts.every(a => distanceToSegment(p, a, gates[0]!) > margin)
        && line.every((b, j) => !j || distanceToSegment(p, line[j - 1]!, b) > margin)
      if (clear && gates.every(g => Math.abs(s - g.s) > radius || Math.abs(p.x - g.x) > radius + g.width / 2))
        return { ...p, kind, radius }
    }
    throw Error('Piste too narrow for obstacle clearance')
  })
  const ice = Array.from({ length: c.iceCount }, (_, i) => {
    const s = station(i, c.iceCount, t.iceLength / 2)
    const x = center(s) + (random() - .5) * (2 * halfWidth - t.iceWidth)
    return { s, x, width: t.iceWidth, length: t.iceLength }
  })
  return { skierClass, length, slope, halfWidth, center, gates, obstacles, ice }
}
