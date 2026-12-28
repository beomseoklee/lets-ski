import { MOTION, TERRAIN } from './config'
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
