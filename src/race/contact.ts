import { CONTACT as c, MOTION, TERRAIN } from './config'
import { firstAt } from './course'
import type { Course, Obstacle, Point, RacerState } from './types'

// Sweep the skis against the two end caps and the strip between them.
function contact(a: Point, b: Point, o: Obstacle) {
  const ds = b.s - a.s, dx = b.x - a.x
  const r = o.radius + MOTION.skierRadius
  const s = a.s - o.s, x = a.x - o.x
  const speed2 = ds * ds + dx * dx
  function cap(u: number, v: number) {
    const c = u * u + v * v - r * r
    if (c <= 0) return 0
    const dot = u * ds + v * dx
    const disc = dot * dot - speed2 * c
    return dot < 0 && disc >= 0 ? c / (Math.sqrt(disc) - dot) : Infinity
  }
  const axis = o.axis
  let time: number
  let ns = s, nx = x, u = 0
  if (axis) {
    const l2 = axis.s ** 2 + axis.x ** 2
    const cross = s * axis.x - x * axis.s
    const step = ds * axis.x - dx * axis.s
    const distance = Math.abs(cross) - r * Math.sqrt(l2)
    const t = distance <= 0 ? 0 : -Math.sign(cross) * distance / step
    const along = (u: number) => ((s + ds * u) * axis.s + (x + dx * u) * axis.x) / l2
    time = Math.min(cap(s - axis.s, x - axis.x), cap(s + axis.s, x + axis.x))
    if (t >= 0 && t <= 1 && Math.abs(along(t)) <= 1) time = Math.min(time, t)
    if (time > 1) return
    u = Math.min(1, Math.max(-1, along(time)))
    ns -= u * axis.s
    nx -= u * axis.x
  } else time = cap(s, x)
  if (time > 1) return
  ns += time * ds
  nx += time * dx
  const cosine = -(ns * ds + nx * dx) / (Math.hypot(ns, nx) * Math.sqrt(speed2) || 1)
  return { time, u, angle: Math.acos(Math.min(1, Math.max(0, cosine))) }
}

export function findImpact(a: RacerState, b: RacerState, course: Course) {
  const size = 1 + TERRAIN.sizeSpread
  const pad = MOTION.skierRadius + Math.max(TERRAIN.logSkew * size / 2 + TERRAIN.logRadius, TERRAIN.rockRadius * size)
  const list = course.obstacles
  let earliest = Infinity
  let impact: RacerState['impact'] = null
  for (let i = firstAt(list, a.s - pad); i < list.length; i++) {
    const o = list[i]!
    if (o.s > b.s + pad) break
    const hit = contact(a, b, o)
    if (!hit || hit.time >= earliest) continue
    if (a.airborne || b.airborne) {
      // A log bridges its two ends, even over a hollow.
      const ds = o.axis?.s ?? 0, dx = o.axis?.x ?? 0
      const left = course.height(o.s - ds, o.x - dx)
      const right = course.height(o.s + ds, o.x + dx)
      const top = left + (right - left) * (1 + hit.u) / 2 + o.height
      if (a.y + (b.y - a.y) * hit.time > top) continue
    }
    earliest = hit.time
    impact = { obstacle: o, speed: Math.hypot(b.vs, b.vx, b.vy), angle: hit.angle }
  }
  return impact
}

interface Side extends Point {
  vs: number
  vx: number
  balance: number
  strength: number
  fallen?: boolean
  grace?: boolean
}

// Integer avalanche, keyed by ordered bibs so each side gets its own sample.
export function impactRoll(seed: number, tick: number, id: number, other: number) {
  let h = seed ^ Math.imul(tick, 0x9e3779b1) ^ Math.imul(id, 0x85ebca6b) ^ Math.imul(other, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}

export function fallChance(side: Pick<Side, 'balance' | 'strength'>, impact: number, { light, hard }: typeof c.skier) {
  const t = Math.max(0, Math.min(1, (impact - light) / (hard - light)))
  return t * t * (3 - 2 * t) * (1 - c.balanceSave * side.balance - c.strengthSave * side.strength)
}

export function resolveContact(a: Side, b: Side, roll: { a: number, b: number }, hard = c.skier.hard) {
  const ds = b.s - a.s, dx = b.x - a.x
  const vs = a.vs - b.vs, vx = a.vx - b.vx
  const distance = Math.hypot(ds, dx)
  const speed = Math.hypot(vs, vx) || 1
  const ns = distance ? ds / distance : vs / speed
  const nx = distance ? dx / distance : vx / speed
  const closing = Math.max(0, vs * ns + vx * nx)
  const gentle = a.grace || b.grace
  const down = a.fallen || b.fallen
  function side(self: Side, other: Side, sign: number, sample: number) {
    const share = (1 + other.strength) / (2 + (a.strength + b.strength))
    const impact = closing * (1 + c.restitution) * share
    const push = down ? 0 : gentle ? Math.min(c.gentle, closing) * share : impact
    const chance = gentle || down ? 0 : fallChance(self, impact, { light: c.skier.light, hard })
    const outcome = gentle || self.fallen || impact < c.skier.light ? 'none' : sample < chance ? 'fall' : 'wobble'
    return { vs: sign * push * ns || 0, vx: sign * push * nx || 0, impact, chance, outcome } as const
  }
  return { closing, a: side(a, b, -1, roll.a), b: side(b, a, 1, roll.b) }
}
