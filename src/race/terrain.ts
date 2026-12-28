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

export function createTerrain(level: SkierClass, seed: number) {
  const { length, halfWidth, slope: pitch, steepest } = CLASSES[level]
  const random = createRng(~seed)
  const phase = () => tau * random()
  const bend = phase(), variation = phase(), face = phase(), bumps = phase()
  const mean = grade(pitch)
  const amplitude = grade(steepest) - mean
  const scale = Math.sqrt(pitch / CLASSES.beginner.slope)
  const start = 64
  const end = length + MOUNTAIN.beyond + 20
  const table = () => new Float64Array(end + start + 4)
  const path = table(), base = table(), bank = table(), shoulder = table()
  let angle = bend
  let y = 0
  for (let s = -start - 1; s <= end + 2; s++) {
    const i = s + start + 1
    const fade = smooth((s - 5) / t.launch) * smooth((length - s) / t.launch)
    const wave = tau * s / (t.pitchCycle * scale) + face + t.waveVariation * Math.sin(s / t.waveScale + variation)
    const gradeHere = mean + amplitude * (.84 * Math.sin(wave) - .12 * Math.cos(2 * wave))
    const launch = smooth(s / t.launch)
    y -= ((1 - launch) * mean * t.launchGrade + launch * gradeHere) * smooth(1 - (s - length) / t.runout)
    base[i] = y + fade * t.bump * Math.sin(s / t.bumpScale + bumps)
    path[i] = t.bend * Math.sin(angle)
    // Positive curvature turns right, so the left shoulder is higher.
    bank[i] = fade * (t.bank * Math.sin(angle) + t.sideSlope * Math.sin(s / t.bankScale + bumps))
    shoulder[i] = t.relief * Math.sin(s / t.flankScale + variation)
    angle += tau / t.wavelength * (1 + t.variation * Math.sin(s / t.bendScale + variation))
  }
  const radius = t.rollRadius * scale
  for (let s = t.rollSpacing; s < length - t.clear; s += t.rollSpacing) {
    // Leave the gate approach grounded.
    let i = start + 1 + s + Math.floor(random() * t.clear)
    while (i < length + start - t.clear && base[i - 1]! - base[i]! > mean) i++
    if (i >= length + start - t.clear) break
    const spacing = length / (CLASSES[level].gateCount + 1)
    const approach = spacing - (i - start - 1) % spacing
    if (approach < t.gateApproach && pitch >= CLASSES.advanced.slope) continue
    for (let j = -Math.floor(radius); j <= radius; j++)
      base[i + j]! += t.rollHeight * (1 + Math.cos(Math.PI * j / radius)) / 2
    s = i - start - 1
  }
  const origin = path[start + 1]!, top = base[start + 1]!
  const index = (s: number) => Math.min(end, Math.max(-start, Math.floor(s))) + start
  function center(s: number) {
    const i = index(s)
    return sample(path, i, s + start - i).value - origin
  }
  function surface(s: number, x: number) {
    const i = index(s), u = s + start - i
    const route = sample(path, i, u)
    const hill = sample(base, i, u)
    const tilt = sample(bank, i, u)
    const offset = x - (route.value - origin)
    const outside = Math.max(0, Math.abs(offset) - halfWidth)
    const flank = outside ? sample(shoulder, i, u) : null
    const rise = outside * outside / (outside + halfWidth)
    const dx = tilt.value + (flank ? flank.value * Math.sign(offset) * (1 - (halfWidth / (outside + halfWidth)) ** 2) : 0)
    const ds = hill.slope + tilt.slope * offset + (flank ? flank.slope * rise : 0) - route.slope * dx
    return { y: hill.value - top + tilt.value * offset + (flank ? flank.value * rise : 0), ds, dx }
  }
  return { center, surface, height: (s: number, x: number) => surface(s, x).y }
}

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
    // Long approach, short downhill face.
    a -= length / 2
    length *= a > 0 ? .5 : 1.5
  }
  const u = a / length, v = b / width
  const l = Math.max(0, 1 - u * u), w = Math.max(0, 1 - v * v)
  const h = p.height * l * w
  return { y: h * l * w, ds: -4 * h * u * w / length, dx: -4 * h * v * l / width }
}

export function addRelief(terrain: ReturnType<typeof createTerrain>, features: Feature[]) {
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
    }
    return ground
  }
  return { center: terrain.center, surface, height: (s: number, x: number) => surface(s, x).y }
}
