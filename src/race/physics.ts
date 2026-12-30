import { CLASSES, CONTACT as c, MOTION as m, START_PUSH, STEP } from './config'
import { fallChance, findImpact, impactRoll } from './contact'
import { turnRate } from './handling'
import { iciness } from './ice'
import { SLOPE_CONFIG } from './slopes'
import type { Course, Handling, Input, Obstacle, RacerState } from './types'

const maxHeading = m.maxHeading * Math.PI / 180
const reference = m.gravity * Math.sin(m.referencePitch * Math.PI / 180) - m.glide
const limit = (v: number, bound: number) => Math.max(-bound, Math.min(bound, v))

export function initialState(): RacerState {
  return {
    s: 0, x: 0, y: 0, speed: 0, vs: 0, vx: 0, vy: 0, heading: 0, airborne: false, landingImpact: 0,
    lastInput: { steer: 0, tuck: false, brake: false }, impact: null,
    edge: 0, stamina: m.stamina, tucking: false, stumble: 0, falls: 0, fall: null, protection: 0,
    nextGate: 0, missed: 0, elapsed: 0, finishTime: null, dnf: false,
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

function resistance(v: number, h: Handling, power: number, downhill: number, tuck: boolean) {
  const air = tuck ? Math.min(v / (1 + h.tuckGain), Math.max(0, v - m.tuckDraft)) : v
  const base = reference * (air / (h.maxSpeed * power)) ** 2 + m.glide * (tuck ? m.tuckGlide : 1)
  const drag = base + wind(air, h)
  if (!tuck) return drag + Math.min(m.releaseLimit, m.release * Math.max(0, base - downhill))

  // Available downhill force fades at terminal speed. Key presses never reset it.
  const drive = downhill - drag
  return drag - Math.max(0, Math.min(m.tuckAcceleration - drive, drive * m.tuckDrive))
}

function glide(r: RacerState, h: Handling, course: Course, power: number, brake: boolean, dt: number) {
  const { ds, dx, y, roughness = 0 } = course.surface(r.s, r.x)
  const { chop, grip: hold, skid } = SLOPE_CONFIG[course.slope]
  const offset = r.x - course.center(r.s)
  const depth = Math.abs(offset) - course.halfWidth
  const icy = iciness(course.ice, r.s, r.x)
  // Rough snow shakes the skis off their line. Balance absorbs it.
  const jolt = Math.max(chop, roughness) * Math.min(1, r.speed / m.joltSpeed) * (1 - h.stability)
  const grip = h.grip * hold * (1 - m.joltGrip * jolt) * (1 - (1 - m.iceGrip) * icy)
  const gravity = m.gravity / (1 + ds * ds + dx * dx)
  const push = r.elapsed < START_PUSH.duration
    ? START_PUSH.acceleration * (1 - r.elapsed / START_PUSH.duration) ** 3
    : Math.max(0, 1 - r.speed / CLASSES[course.skierClass].skateSpeed) * m.skate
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
  const carve = (1 - icy) * m.carve * Math.abs(r.edge)
  const v = before - (1 - carve) * (1 - h.stability) * (before - after)
  const downhill = -ds * Math.sqrt(m.gravity * gravity)
  const drag = resistance(v, h, power, downhill, r.tucking)
  const edge = skid * (m.edgeDrag - m.edgeSave * h.carving) * Math.abs(r.edge) * v * s * s
  const loss = drag + edge + m.joltLoss * jolt * v + (brake ? h.brakePower : 0) + (depth > 0 ? m.snowDrag * v : 0)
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

export function fall(r: RacerState, h: Handling, source: NonNullable<RacerState['fall']>['source']) {
  const duration = c.recovery - h.balance * c.balanceGain - h.strength * c.strengthGain
  r.falls++
  r.fall = { time: 0, duration, source }
  r.stumble = r.edge = 0
  r.tucking = false
  r.airborne = false
}

function rejoin(r: RacerState, course: Course) {
  r.heading = Math.atan2(course.center(r.s + c.rejoin) - r.x, c.rejoin)
}

function slide(r: RacerState, course: Course, dt: number) {
  const f = r.fall!
  const time = f.time + dt
  if (time < c.tumble) {
    slow(r, Math.exp(-c.friction * dt))
    r.s += r.vs * dt
    r.x += r.vx * dt
  } else slow(r, 0)
  r.fall = { ...f, time }
  if (time >= f.duration) {
    r.fall = null
    r.protection = c.protection
    rejoin(r, course)
  }
  align(r, course)
}

// Move monotonically through a cluster so a second solid can't push us back inside the first.
function clearSolid(r: RacerState, course: Course, obstacle: Obstacle) {
  const center = course.center(r.s)
  const edge = Math.abs(r.x - center) >= course.halfWidth
  const direction = edge ? Math.sign(center - r.x) : Math.sign(r.x - obstacle.x) || Math.sign(center - obstacle.x) || 1
  let o: Obstacle | undefined = obstacle
  r.airborne = false
  while (o) {
    r.x = o.x + direction * (o.radius + Math.abs(o.axis?.x ?? 0) + m.skierRadius + m.push)
    o = findImpact(r, r, course)?.obstacle
  }
}

function align(r: RacerState, course: Course) {
  const { y, ds, dx } = course.surface(r.s, r.x)
  if (!r.airborne || r.y <= y) {
    r.airborne = false
    r.y = y
    r.vy = r.vs * ds + r.vx * dx
  }
  r.speed = Math.hypot(r.vs, r.vx, r.vy)
}

export function placeRacer(r: RacerState, course: Course) {
  const solid = findImpact(r, r, course)
  if (solid) clearSolid(r, course, solid.obstacle)
  align(r, course)
}

export function stepRacer(state: RacerState, input: Input, handling: Handling, course: Course, dt = STEP,
  seed = 0, id = 0): RacerState {
  if (state.finishTime !== null || state.dnf) return state
  const next: RacerState = { ...state, landingImpact: 0, impact: null, lastInput: input }
  next.stumble = Math.max(0, state.stumble - dt)
  next.protection = Math.max(0, state.protection - dt)
  const control = !state.fall && state.stumble <= 0
  const brake = control && input.brake
  const tuck = control && input.tuck && !brake && !state.airborne
  const steer = control ? limit(input.steer, 1) : 0
  const fitness = Math.min(1, state.stamina / m.fatigueThreshold)
  const power = 1 - m.fatigueLoss * (1 - fitness)
  next.tucking = tuck
  next.stamina = Math.max(0, Math.min(m.stamina, state.stamina + (tuck ? -handling.staminaDrain * SLOPE_CONFIG[course.slope].tire : m.regen) * dt))
  const rate = turnRate(handling, state.speed) * power * (tuck ? m.tuckTurning : 1)
  if (state.fall) slide(next, course, dt)
  else if (state.airborne) {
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
  while (next.nextGate < course.gates.length) {
    const gate = course.gates[next.nextGate]!
    if (gate.s > next.s) break
    next.nextGate++
    if (gate.s <= state.s) continue
    const x = xAt(gate.s)
    if (x < gate.x - gate.width / 2 || x > gate.x + gate.width / 2) next.missed++
  }

  next.impact = findImpact(state, next, course)
  // A ski can clear the leading edge of a log but land on its far end.
  if (state.airborne && !next.airborne && !next.impact) next.impact = findImpact(next, next, course)
  const canFall = !state.fall && !state.protection && state.elapsed >= c.grace
  const tick = Math.round(state.elapsed / STEP)
  if (next.impact) {
    const { obstacle, speed, angle } = next.impact
    const severity = speed * Math.cos(angle) * obstacle.hardness
    next.tucking = false
    if (canFall && impactRoll(seed, tick, id, -1) < fallChance(handling, severity, c.obstacle))
      fall(next, handling, 'obstacle')
    if (!next.fall && !next.protection) next.stumble = handling.stumbleRecovery
    slow(next, m.hitSpeed)
    next.edge = next.vx = 0
    clearSolid(next, course, obstacle)
    rejoin(next, course)
  }
  if (canFall && !next.fall && next.landingImpact > c.landing.light &&
    impactRoll(seed, tick, id, -2) < fallChance(handling, next.landingImpact, c.landing)) {
    fall(next, handling, 'landing')
  }
  next.elapsed += dt
  if (next.s >= course.length) {
    next.elapsed = next.finishTime = state.elapsed + dt * crossing(course.length)
    next.x = xAt(course.length)
    next.s = course.length
  }
  if (next.impact || next.finishTime !== null) align(next, course)
  else next.speed = Math.sqrt(next.vs ** 2 + next.vx ** 2 + next.vy ** 2)
  return next
}
