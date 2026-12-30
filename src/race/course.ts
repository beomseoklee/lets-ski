import { courseConfig, SLOPE_CONFIG, type Slope } from './slopes'
import type { SkierClass } from '../skier'
import { CLASSES, MOTION, MOUNTAIN, OPPONENTS, START_SPACING, TERRAIN as t } from './config'
import { addRelief, createTerrain } from './terrain'
import { createIce } from './ice'
import { createRng } from './rng'
import type { Course, Feature, Gate, Obstacle } from './types'

export const startLanes: readonly number[] = Array.from({ length: OPPONENTS + 1 }, (_, i) =>
  (i - OPPONENTS / 2) * START_SPACING)

// All lanes merge with shared tangents at the flags.
export function racingLine(course: Pick<Course, 'gates' | 'length' | 'center'>, s: number, lane = 0) {
  const { gates, length, center } = course
  const i = Math.floor(s / gates[0]!.s)
  const a = gates[i - 1], b = gates[i]
  const start = a?.s ?? 0
  const u = (s - start) / ((b?.s ?? length) - start || 1)
  const left = a ? a.x - center(start) : lane
  const right = b ? b.x - center(b.s) : 0
  return center(s) + left + (right - left) * (1 - Math.cos(Math.PI * u)) / 2
}

export function firstAt(points: { s: number }[], s: number) {
  let low = 0, high = points.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (points[mid]!.s < s) low = mid + 1
    else high = mid
  }
  return low
}

export function generateCourse(skierClass: SkierClass, seed: number, slope: Slope = 'forest'): Course {
  const c = courseConfig(skierClass, slope)
  const style = SLOPE_CONFIG[slope]
  const { length, halfWidth } = c
  const random = createRng(seed)
  const terrain = createTerrain(skierClass, seed, slope)
  const { center } = terrain
  const side = () => random() < .5 ? -1 : 1
  const first = side()
  const spacing = length / (c.gateCount + 1)
  const gates = Array.from({ length: c.gateCount }, (_, i) => {
    const s = spacing * (i + 1)
    return { s, x: center(s) + first * (i % 2 ? -1 : 1) * c.gateOffset, width: c.gateWidth }
  })
  const line = (s: number, lane = 0) => racingLine({ gates, length, center }, s, lane)
  const features: Feature[] = []
  const ice: Course['ice'] = []
  const obstacles: Obstacle[] = []
  const { kinds, solids } = style
  const shift = Math.floor(random() * kinds.length)
  const scale = Math.min(1, c.speed / CLASSES.master.speed)
  let narrows = 0
  for (let i = 0; i < c.features; i++) {
    const kind = kinds[(i + shift) % kinds.length]!
    if (kind === 'narrow') {
      narrows++
      continue
    }
    const slot = 1 + Math.floor((c.gateCount - 2) * (i + .5) / c.features)
    const start = spacing * slot
    const station = start + spacing * (.3 + random() * .4)
    if (kind === 'drop') {
      // Land before the next turn, leaving the flags on undisturbed snow.
      const lip = start + (spacing - t.dropLength) / 2
      const x = center(lip) + (random() * 2 - 1) * (halfWidth - t.dropWidth / 2)
      const mid = lip + t.dropLength / 2
      const height = terrain.reliefHeight(kind, mid, t.dropWidth, t.dropLength)
      features.push({ kind, x, s: mid, width: t.dropWidth, length: t.dropLength, height })
      continue
    }
    const width = t.fieldWidth * (.5 + scale / 2) * (kind === 'ice' ? style.iceWidth : 1)
    const extent = t.fieldLength / 2
    const buffer = extent + c.speed * t.gateRun
    const s = Math.max(t.start + extent, start + buffer, Math.min(station, start + spacing - buffer))
    // Keep a clean option alongside each feature, even across a bend.
    const sign = line(s) > center(s) ? -1 : 1
    const height = terrain.reliefHeight(kind, s, width, 2 * extent)
    let edge = -Infinity
    for (const station of [s - extent, s, s + extent]) {
      const i = Math.floor(station / spacing)
      const a = gates[i - 1]!, b = gates[i]!
      const chord = a.x + (b.x - a.x) * (station - a.s) / spacing
      edge = Math.max(edge, sign * chord, sign * line(station))
      if (height) edge = Math.max(edge, sign * center(station))
    }
    const x = sign * Math.min(sign * center(s) + halfWidth - width / 2, edge + width * (.5 + random() / 5))
    features.push({ s, x, kind, width, length: 2 * extent, height })
    if (kind === 'ice') ice.push(...createIce(createRng(seed ^ Math.imul(i + 1, 0x1f3d5b79)), { s, x, width, length: 2 * extent }, sign))
  }
  const surface = addRelief(terrain, features)
  const drops = features.filter(p => p.kind === 'drop')
  function open(s: number, r: number) {
    return s - r >= t.start && s + r <= length - t.clear &&
      drops.every(p => s + r < p.s - p.length / 2 - t.approach || s - r > p.s + p.length / 2 + t.landing)
  }

  // Protect both the carved line and a direct chord between flags. Pad the
  // metre samples by their maximum interpolation error and half a log sample.
  const margin = c.clearance + MOTION.skierRadius
  const recovery = t.recovery * scale * scale
  const route = Array.from({ length: length + 1 }, (_, s) => {
    const i = Math.floor(s / spacing)
    const a = gates[i - 1], b = gates[i]
    const u = (s - (a?.s ?? 0)) / spacing
    const extent = (lane: number) => (a?.x ?? lane) * (1 - u) + (b?.x ?? center(length)) * u
    const lane = startLanes[OPPONENTS]!
    const extra = recovery * Math.min(1, u * 6, (1 - u) * 6)
    return { low: Math.min(line(s, -lane), extent(-lane) - extra), high: Math.max(line(s, lane), extent(lane) + extra) }
  })
  function clear(s: number, x: number, r: number) {
    const radius = r + margin + .09
    for (let i = Math.ceil(s - radius); i <= s + radius; i++) {
      const { low, high } = route[i]!
      if (Math.max(low - x, x - high, 0) ** 2 + (i - s) ** 2 <= radius ** 2) return false
    }
    return true
  }
  function visible(s: number, x: number, height: number, distance: number, lane = 0) {
    const y = surface.height(s, x) + height / 2
    const start = s - distance
    const eyeX = line(start, lane)
    const eyeY = surface.height(start, eyeX) + t.sightHeight
    for (let j = .5; j < distance; j += .5) {
      const u = j / distance
      if (surface.height(start + j, eyeX + u * (x - eyeX)) + t.sightMargin > eyeY + u * (y - eyeY)) return false
    }
    return true
  }
  function make(kind: Obstacle['kind'], s: number, x: number): Obstacle {
    const size = 1 + t.sizeSpread * (2 * random() - 1)
    const base = { kind, s, x, solid: true as const, hardness: t.hardness[kind] }
    if (kind === 'tree') return { ...base, radius: size * t.treeRadius, height: size * t.treeRadius * t.crown * 4 }
    if (kind === 'rock') return { ...base, radius: size * t.rockRadius, height: size * t.rockRadius * 2 }
    if (kind === 'stump') return { ...base, radius: size * t.stumpRadius, height: size * t.stumpHeight }
    const axis = { x: size * t.logSpan / 2, s: side() * size * t.logSkew / 2 }
    return { ...base, radius: t.logRadius, height: 2 * t.logRadius, axis }
  }
  const span = c.speed * c.reaction
  function fits(o: Obstacle, narrow = false) {
    const { s, x, radius, axis, height } = o
    if (!open(s, radius + Math.abs(axis?.s ?? 0))) return false
    const gate = gates[Math.round(s / spacing) - 1]
    if (gate && Math.abs(s - gate.s) <= radius + Math.abs(axis?.s ?? 0) + MOTION.skierRadius
      && Math.abs(x - gate.x) <= gate.width / 2 + radius + (axis?.x ?? 0) + MOTION.skierRadius) return false
    // Keep both flags in view, including through the pine crowns.
    const next = gates[Math.floor(s / spacing)]
    if (next && next.s - s <= span) {
      const u = (next.s - s) / span
      const cover = radius * (o.kind === 'tree' ? t.crown : 1) + (axis?.x ?? 0)
      for (const sign of [-1, 1]) {
        const edge = next.x + sign * next.width / 2
        const sight = edge + (line(next.s - span, sign * startLanes[OPPONENTS]!) - edge) * u
        if (Math.abs(x - sight) <= cover) return false
      }
    }
    const n = axis ? Math.ceil(Math.hypot(axis.s, axis.x) * 2) : 0
    for (let i = -n; i <= n; i++) {
      const a = axis ? s + i * axis.s / n : s, b = axis ? x + i * axis.x / n : x
      // Allow for skis trailing the bend between turns on the fastest courses.
      if (!narrow && c.speed >= CLASSES.master.speed && Math.abs(b - center(a - t.trail)) < radius + margin) return false
      if (Math.abs(b - center(a)) + radius > halfWidth || !clear(a, b, radius + (axis ? .25 : 0))) return false
    }
    if (obstacles.some(p => Math.abs(p.s - s) < p.radius + radius + Math.abs(p.axis?.s ?? 0) + Math.abs(axis?.s ?? 0)
      && Math.abs(p.x - x) < p.radius + radius + (p.axis?.x ?? 0) + (axis?.x ?? 0))) return false
    if (!visible(s, x, height, span) || !visible(s, x, height, span / 2)) return false
    return s - span >= spacing || startLanes.every(lane => visible(s, x, height, span, lane))
  }

  function narrow(g: Gate) {
    const kind = random() < t.pineNarrowChance ? 'tree' : 'rock'
    const pair = [-1, 1].map(sign => make(kind, g.s, g.x + sign * (g.width / 2 + t.narrowMargin)))
    if (!pair.every(o => fits(o, true))) return false
    obstacles.push(...pair)
    features.push({ ...g, kind: 'narrow', length: t.groupSpacing, height: 0 })
    return true
  }
  const offset = Math.floor(random() * gates.length)
  for (let i = 0; i < gates.length && narrows; i++) {
    const g = gates[(offset + i) % gates.length]!
    if (features.every(p => Math.abs(g.s - p.s) > p.length) && narrow(g)) narrows--
  }
  const count = Math.round(c.density * length / 100)
  for (let attempt = 0; attempt < count * t.attempts && obstacles.length < count; attempt++) {
    const kind = solids[Math.floor(random() * solids.length)]!
    const group = (kind === 'tree' || kind === 'rock') && random() < t.groupChance ? 2 + Math.floor(random() * 4) : 1
    const s = t.start + random() * (length - t.start - t.clear)
    const sign = side()
    const o = make(kind, s, 0)
    o.x = random() < t.edgeChance ? line(s) + sign * (margin + recovery + o.radius + (o.axis?.x ?? 0) + t.near * random())
      : center(s) + sign * random() * halfWidth
    if (!fits(o)) continue
    obstacles.push(o)
    for (let j = 1; j < group && obstacles.length < count; j++) {
      const member = make(kind, s + j * t.groupSpacing, o.x + (random() - .5) * t.groupSpacing)
      if (!fits(member)) break
      obstacles.push(member)
    }
  }
  for (const sign of [-1, 1]) {
    for (let s = t.start + 1; s < length - t.clear; s += MOUNTAIN.treeSpacing / style.trees) {
      if (!open(s, 1)) continue
      const clearing = Math.max(0, Math.sin(s / t.forestScale + sign)) * t.clearing
      const gap = t.forestGap + style.depth * (t.forestDepth * random() ** 2 + clearing)
      const x = center(s) + sign * (halfWidth + gap)
      obstacles.push(make('tree', s, x))
    }
  }
  obstacles.sort((a, b) => a.s - b.s)
  features.sort((a, b) => a.s - b.s)
  return { skierClass, slope, length, halfWidth, elevation: terrain.elevation, ...surface, gates, obstacles, features, ice }
}
