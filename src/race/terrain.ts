import { courseConfig, SLOPE_CONFIG, type Slope } from './slopes'
import type { Feature } from './types'
import type { SkierClass } from '../skier'
import { CLASSES, MOUNTAIN, TERRAIN as t } from './config'
import { createRng } from './rng'

const tau = 2 * Math.PI
const grade = (degrees: number) => Math.tan(degrees * Math.PI / 180)
function smooth(u: number) {
  const v = Math.max(0, Math.min(1, u))
  return v * v * (3 - 2 * v)
}

// Cubic through metre samples with shared centred tangents at each knot.
function sample(table: Float64Array, i: number, u: number) {
  const a = table[i]!, b = table[i + 1]!, c = table[i + 2]!, d = table[i + 3]!
  const m = (c - a) / 2
  const p = 3 * (c - b) - 2 * m - (d - b) / 2
  const q = 2 * (b - c) + m + (d - b) / 2
  return { value: b + u * (m + u * (p + u * q)), slope: m + u * (2 * p + 3 * u * q) }
}

// The derivative lies between the three controls of its quadratic Bezier curve.
function slopes(table: Float64Array, i: number) {
  const left = (table[i + 2]! - table[i]!) / 2
  const right = (table[i + 3]! - table[i + 1]!) / 2
  const middle = 3 * (table[i + 2]! - table[i + 1]!) - left - right
  return { max: Math.max(left, middle, right), size: Math.max(Math.abs(left), Math.abs(middle), Math.abs(right)) }
}

export function createTerrain(level: SkierClass, seed: number, slope: Slope = 'forest') {
  const { length, halfWidth, slope: pitch, steepest, bend: amplitude, wavelength, speed } = courseConfig(level, slope)
  const random = createRng(~seed)
  const phase = () => tau * random()
  const bend = phase(), variation = phase(), face = phase()
  const mean = grade(pitch)
  const power = t.easing + t.spread * Math.sin(face)
  const extra = (grade(steepest) - mean) / power
  const bottom = mean - extra
  const start = 64
  const end = length + MOUNTAIN.beyond + 20
  const table = () => new Float64Array(end + start + 4)
  const path = table(), base = table(), bank = table()
  let angle = bend
  let y = 0
  for (let s = -start - 1; s <= end + 2; s++) {
    const i = s + start + 1
    const fade = smooth(s / t.bankFade) * smooth((length - s) / t.bankFade)
    // Integrate a steadily easing grade with a fixed total drop.
    const left = length - s
    if (left >= 0) y = -s * mean - extra * left * (1 - (left / length) ** power)
    else y -= bottom + (mean * t.exitGrade - bottom) * smooth(-left / t.runout)
    base[i] = y
    path[i] = amplitude * Math.sin(angle)
    bank[i] = fade * mean * t.bank * Math.sin(angle)
    angle += tau / wavelength * (1 + t.variation * Math.sin(s / t.bendScale + variation))
  }
  const origin = path[start + 1]!, top = base[start + 1]!
  const index = (s: number) => Math.min(end, Math.max(-start, Math.floor(s))) + start
  function center(s: number) {
    const i = index(s)
    return sample(path, i, s + start - i).value - origin
  }
  function elevation(s: number) {
    const i = index(s)
    return sample(base, i, s + start - i).value - top
  }
  function surface(s: number, x: number) {
    const i = index(s), u = s + start - i
    const route = sample(path, i, u)
    const hill = sample(base, i, u)
    const tilt = sample(bank, i, u)
    const offset = x - (route.value - origin)
    const outside = Math.max(0, Math.abs(offset) - halfWidth)
    if (!outside) return {
      y: hill.value - top + tilt.value * offset,
      ds: hill.slope + tilt.slope * offset - route.slope * tilt.value, dx: tilt.value,
    }
    // Blend from the bank into opposite, slowly opening valley walls.
    const sign = Math.sign(offset)
    const phase = s / t.wallScale + face
    const rise = outside * outside / (outside + t.shoulder)
    const cross = t.wall + sign * (t.opening * Math.sin(phase) - tilt.value)
    const dx = tilt.value + cross * sign * (1 - (t.shoulder / (outside + t.shoulder)) ** 2)
    const ds = hill.slope + tilt.slope * (offset - sign * rise) - route.slope * dx
      + sign * rise * t.opening * Math.cos(phase) / t.wallScale
    return { y: hill.value - top + tilt.value * offset + cross * rise, ds, dx }
  }

  function reliefHeight(kind: Feature['kind'], s: number, width: number, span: number) {
    if (kind === 'ice') return 0
    const drop = kind === 'drop', rut = kind === 'ruts'
    const scale = Math.min(1, speed / CLASSES.advanced.speed)
    const depth = scale < 1 ? t.smallDrop : t.dropDepth
    const height = drop ? -depth : (rut ? -t.rutDepth : t.mogulHeight) * scale
    // max |d(1-u²)²/du| = 8/(3√3). Only recovery can oppose gravity on a drop.
    const peak = 8 / (3 * Math.sqrt(3))
    const along = drop ? 1.5 / (span - t.dropFace) : peak * (rut ? 2 : 6) / span
    const across = peak * (drop ? 2 : rut ? 10 : 4) / width
    let limit = Math.abs(height) * SLOPE_CONFIG[slope].relief
    const minimum = t.minimum * mean
    for (let i = index(s - span / 2); i <= index(s + span / 2); i++) {
      const turn = slopes(path, i).size
      const rotation = slopes(bank, i).size
      const descent = -slopes(base, i).max - rotation * halfWidth
      // At fixed x the bank moves past us. Following a bend we cross the feature.
      const straight = descent - turn * (Math.abs(bank[i + 1]!) + rotation) - minimum
      const curved = descent - minimum * Math.hypot(1, turn)
      limit = Math.min(limit, straight / along, curved / (along + turn * across))
    }
    return Math.sign(height) * limit
  }
  return { center, surface, elevation, height: (s: number, x: number) => surface(s, x).y, reliefHeight }
}

type Ground = Pick<ReturnType<typeof createTerrain>, 'center' | 'height' | 'surface'>

// Rounded lip and landing with a constant extra grade between them.
function dropFace(a: number, span: number) {
  const { dropFace: face, roundLip: r } = t
  if (a >= face) {
    const u = (a - face) / (span - face)
    return { value: 1 - smooth(u), slope: -6 * u * (1 - u) / (span - face) }
  }
  const rate = 1 / (face - r)
  const d = Math.min(a, face - a)
  if (d >= r) return { value: (a - r / 2) * rate, slope: rate }
  const rounded = rate * d * d / (2 * r)
  return { value: a < r ? rounded : 1 - rounded, slope: rate * d / r }
}

/** Height of a feature's bump as a share of its peak. */
export const bump = (p: Feature, s: number, x: number) => Math.abs(relief(p, s, x).y / p.height)

// Compact, C1 hills. Reduce to the cell containing the skis, even in a field.
function relief(p: Feature, s: number, x: number) {
  let a = s - p.s, b = x - p.x
  let length = p.length / 2, width = p.width / 2
  if (p.kind === 'moguls') {
    length /= 3
    width /= 2
    const row = Math.round(a / (2 * length))
    a -= 2 * row * length
    b -= row ? (b < 0 ? -width : width) : 0
  } else if (p.kind === 'ruts') {
    width /= 5
    b -= 2 * width * Math.round(b / (2 * width))
  } else {
    const { value, slope } = dropFace(a + length, p.length)
    const v = b / width, w = 1 - v * v
    return { y: p.height * value * w * w, ds: p.height * slope * w * w, dx: -4 * p.height * value * v * w / width }
  }
  const u = a / length, v = b / width
  const l = Math.max(0, 1 - u * u), w = Math.max(0, 1 - v * v)
  const h = p.height * l * w
  return { y: h * l * w, ds: -4 * h * u * w / length, dx: -4 * h * v * l / width }
}

export function addRelief(terrain: Ground, features: Feature[]) {
  const at: Feature[] = []
  for (const p of features) {
    if (!p.height) continue
    for (let s = Math.floor(p.s - p.length / 2); s <= p.s + p.length / 2; s++) at[s] = p
  }
  function surface(s: number, x: number) {
    const ground = terrain.surface(s, x)
    const p = at[Math.floor(s)]
    if (p && Math.abs(x - p.x) < p.width / 2 && Math.abs(s - p.s) < p.length / 2) {
      const bump = relief(p, s, x)
      ground.y += bump.y
      ground.ds += bump.ds
      ground.dx += bump.dx
      if (p.kind === 'moguls' || p.kind === 'ruts') return { ...ground, roughness: Math.abs(bump.y / p.height) }
    }
    return ground
  }
  return { center: terrain.center, surface, height: (s: number, x: number) => surface(s, x).y }
}
