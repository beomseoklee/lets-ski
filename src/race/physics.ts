import { MISS_SLOW, MISS_SPEED, MOTION as m, STEP } from './config'
import { findImpact } from './contact'
import { turnRate } from './handling'
import type { Course, Handling, Input, RacerState } from './types'

const maxHeading = m.maxHeading * Math.PI / 180
const reference = m.gravity * Math.sin(m.referencePitch * Math.PI / 180) - m.glide
const limit = (v: number, bound: number) => Math.max(-bound, Math.min(bound, v))

export function initialState(): RacerState {
  return {
    s: 0, x: 0, y: 0, speed: 0, vs: 0, vx: 0, vy: 0, heading: 0, airborne: false, landingImpact: 0,
    lastInput: { steer: 0, tuck: false, brake: false }, impact: null,
    edge: 0, stamina: m.stamina, tucking: false, stumble: 0, immunity: 0,
    nextGate: 0, missed: 0, missSlow: 0, elapsed: 0, finishTime: null, dnf: false,
  }
}

function slow(r: RacerState, fraction: number) {
  r.vs *= fraction
  r.vx *= fraction
  if (!r.airborne) r.vy *= fraction
}

function wind(speed: number, h: Handling) {
  return m.dragGrowth * Math.max(0, speed - m.dragOnset - m.dragScale * h.maxSpeed) ** 2
}

function glide(r: RacerState, h: Handling, course: Course, power: number, brake: boolean, dt: number) {
  const { ds, dx, y } = course.surface(r.s, r.x)
  const offset = r.x - course.center(r.s)
  const depth = Math.abs(offset) - course.halfWidth
  const icy = course.ice.some(p => Math.abs(r.s - p.s) <= p.length / 2 && Math.abs(r.x - p.x) <= p.width / 2)
  const grip = h.grip * (icy ? m.iceGrip : 1)
  const gravity = m.gravity / (1 + ds * ds + dx * dx)
  const push = Math.max(0, 1 - r.speed / m.skateSpeed) * (m.skate + Math.max(0, gravity * ds))
  r.vs += (push - gravity * ds) * dt
  r.vx -= gravity * dx * dt

  // Remove the slipping component in the tangent plane, retaining momentum along the skis.
  const s = Math.cos(r.heading), x = Math.sin(r.heading), up = ds * s + dx * x
  const vertical = ds * r.vs + dx * r.vx
  const before = Math.sqrt(r.vs ** 2 + r.vx ** 2 + vertical ** 2)
  const along = (s * r.vs + x * r.vx + up * vertical) / (1 + up * up)
  const bite = Math.min(1, grip * dt)
  r.vs = Math.max(0, r.vs + (along * s - r.vs) * bite)
  r.vx += (along * x - r.vx) * bite
  r.vy = ds * r.vs + dx * r.vx
  // Balanced skiers redirect more of the slip into a carve.
  const after = Math.sqrt(r.vs ** 2 + r.vx ** 2 + r.vy ** 2)
  const v = after + h.stability * (before - after)
  const drag = reference * (v / (h.maxSpeed * power * (r.tucking ? 1 + h.tuckGain : 1))) ** 2
  const loss = drag + wind(v, h) + m.glide + (brake ? h.brakePower : 0) + (depth > 0 ? m.snowDrag * v : 0)
  const speed = after ? Math.max(0, v - dt * loss) : 0
  if (after) slow(r, speed / after)
  r.s += r.vs * dt
  r.x += r.vx * dt
  const freeY = y + dt * (r.vy - m.gravity * dt / 2)
  if (depth > 0) r.x -= Math.sign(offset) * Math.min(1, m.returnRate * dt) * (depth + m.inset)
  const ground = course.surface(r.s, r.x)
  if (depth <= 0 && freeY > ground.y + 1e-6) {
    r.airborne = true
    r.y = freeY
    r.vy -= m.gravity * dt
    r.edge = 0
  } else {
    // Rotate the velocity onto the new tangent without adding energy.
    r.y = ground.y
    r.vy = r.vs * ground.ds + r.vx * ground.dx
    if (speed) slow(r, speed / Math.sqrt(r.vs ** 2 + r.vx ** 2 + r.vy ** 2))
  }
}

function fly(r: RacerState, course: Course, h: Handling, dt: number) {
  const factor = 1 - wind(r.speed, h) * dt / (r.speed || 1)
  r.vs *= factor
  r.vx *= factor
  r.vy *= factor
  r.s += r.vs * dt
  r.x += r.vx * dt
  r.y += (r.vy - m.gravity * dt / 2) * dt
  r.vy -= m.gravity * dt
  const { y, ds, dx } = course.surface(r.s, r.x)
  if (r.y > y) return
  r.airborne = false
  r.y = y
  const normal = Math.sqrt(1 + ds * ds + dx * dx)
  r.landingImpact = Math.max(0, (ds * r.vs + dx * r.vx - r.vy) / normal)
  r.vs -= ds * r.landingImpact / normal
  r.vx -= dx * r.landingImpact / normal
  r.vy = ds * r.vs + dx * r.vx
  slow(r, Math.max(0, 1 - m.landingLoss * Math.max(0, r.landingImpact - m.softLanding)))
}

export function stepRacer(state: RacerState, input: Input, handling: Handling, course: Course, dt = STEP): RacerState {
  if (state.finishTime !== null || state.dnf) return state
  const next: RacerState = { ...state, landingImpact: 0, impact: null, lastInput: input }
  const control = state.stumble <= 0
  const brake = control && input.brake
  const tuck = control && input.tuck && !brake && !state.airborne
  const steer = control ? limit(input.steer, 1) : 0
  const fitness = Math.min(1, state.stamina / m.fatigueThreshold)
  const power = 1 - m.fatigueLoss * (1 - fitness)
  next.tucking = tuck
  next.stamina = Math.max(0, Math.min(m.stamina, state.stamina + (tuck ? -handling.staminaDrain : m.regen) * dt))
  const rate = turnRate(handling, state.speed) * power * (tuck ? m.tuckTurning : 1)
  if (state.airborne) {
    next.edge = 0
    next.heading = limit(state.heading + steer * rate * m.airTurn * dt, maxHeading)
    fly(next, course, handling, dt)
  } else {
    const direction = Math.atan(course.center(state.s + .5) - course.center(state.s - .5))
    const turn = control ? steer || limit((direction - state.heading) * m.centerRate / rate, 1) : 0
    next.edge += (turn - state.edge) * Math.min(1, handling.edgeResponse * power * dt)
    next.heading = limit(state.heading + next.edge * rate * dt, maxHeading)
    glide(next, handling, course, power, brake, dt)
  }

  const crossing = (s: number) => (s - state.s) / (next.s - state.s)
  const xAt = (s: number) => state.x + (next.x - state.x) * crossing(s)
  next.missSlow = Math.max(0, state.missSlow - dt)
  while (next.nextGate < course.gates.length) {
    const gate = course.gates[next.nextGate]!
    if (gate.s > next.s) break
    next.nextGate++
    if (gate.s > state.s && Math.abs(xAt(gate.s) - gate.x) > gate.width / 2) {
      next.missed++
      slow(next, MISS_SPEED)
      next.missSlow = MISS_SLOW
    }
  }

  next.stumble = Math.max(0, state.stumble - dt)
  next.immunity = Math.max(0, state.immunity - dt)
  if (!next.immunity) next.impact = findImpact(state, next, course)
  if (next.impact) {
    const o = next.impact.obstacle
    next.tucking = false
    slow(next, m.hitSpeed)
    next.stumble = handling.stumbleRecovery
    next.immunity = next.stumble + m.immunity
    next.edge = next.vx = next.heading = 0
    const direction = Math.sign(next.x - o.x) || Math.sign(course.center(next.s) - o.x) || 1
    next.x = o.x + direction * (o.radius + (o.axis?.x ?? 0) + m.skierRadius + m.push)
  }
  next.elapsed += dt
  if (next.s >= course.length) {
    next.elapsed = next.finishTime = state.elapsed + dt * crossing(course.length)
    next.x = xAt(course.length)
    next.s = course.length
  }
  if (next.stumble > state.stumble || next.finishTime !== null) {
    const { y, ds, dx } = course.surface(next.s, next.x)
    if (!next.airborne || next.y <= y) {
      next.airborne = false
      next.y = y
      next.vy = next.vs * ds + next.vx * dx
    }
  }
  next.speed = Math.sqrt(next.vs ** 2 + next.vx ** 2 + next.vy ** 2)
  return next
}
