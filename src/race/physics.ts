import { MISS_SLOW, MISS_SPEED, MOTION as m, STEP } from './config'
import { distanceToSegment } from './course'
import type { Course, Handling, Input, RacerState } from './types'

export function initialState(): RacerState {
  return {
    s: 0, x: 0, speed: 0, vx: 0, edge: 0, stamina: m.stamina, tucking: false, stumble: 0, immunity: 0,
    nextGate: 0, missed: 0, missSlow: 0, elapsed: 0, finishTime: null, dnf: false,
  }
}

export function stepRacer(state: RacerState, input: Input, handling: Handling, course: Course, dt = STEP): RacerState {
  if (state.finishTime !== null || state.dnf) return state
  const next = { ...state }
  const control = state.stumble <= 0
  const brake = control && input.brake
  const tuck = control && input.tuck && !brake
  const steer = control ? Math.max(-1, Math.min(1, input.steer)) : 0
  const fitness = Math.min(1, state.stamina / m.fatigueThreshold)
  const power = 1 - m.fatigueLoss * (1 - fitness)
  next.tucking = tuck
  next.stamina = Math.max(0, Math.min(m.stamina, state.stamina + (tuck ? -handling.staminaDrain : m.regen) * dt))
  next.edge += (steer - state.edge) * Math.min(1, handling.edgeResponse * power * dt)

  const outside = Math.abs(state.x - course.center(state.s)) > course.halfWidth
  const gravity = m.gravity * Math.sin(course.slope * Math.PI / 180)
  const terminal = handling.maxSpeed * power * (tuck ? 1 + handling.tuckGain * fitness : 1)
  const drag = gravity * (state.speed / terminal) ** 2
  const loss = state.speed * (handling.speedLossInTurn * next.edge ** 2 + (outside ? m.snowDrag : 0))
  next.speed = Math.max(0, state.speed + (gravity - drag - loss - (brake ? handling.brakePower : 0)) * dt)
  next.s += (state.speed + next.speed) * dt / 2

  const icy = course.ice.some(p => Math.abs(state.s - p.s) <= p.length / 2 && Math.abs(state.x - p.x) <= p.width / 2)
  const grip = handling.grip * (icy ? 1 - m.iceLoss * (1 - handling.stability) : 1)
  const target = Math.min(handling.maxCarve, next.speed * m.carve) * next.edge * power * (tuck ? m.tuckTurning : 1)
  next.vx += (target - state.vx) * Math.min(1, grip * dt)
  next.x += next.vx * dt
  const offset = next.x - course.center(next.s)
  const depth = Math.abs(offset) - course.halfWidth
  if (depth > 0) next.x -= Math.sign(offset) * (depth + m.inset) * Math.min(1, m.returnRate * dt)

  const crossing = (s: number) => (s - state.s) / (next.s - state.s)
  const xAt = (s: number) => state.x + (next.x - state.x) * crossing(s)
  next.missSlow = Math.max(0, state.missSlow - dt)
  while (next.nextGate < course.gates.length) {
    const gate = course.gates[next.nextGate]!
    if (gate.s > next.s) break
    next.nextGate++
    if (gate.s > state.s && Math.abs(xAt(gate.s) - gate.x) > gate.width / 2) {
      next.missed++
      next.speed *= MISS_SPEED
      next.missSlow = MISS_SLOW
    }
  }

  next.stumble = Math.max(0, state.stumble - dt)
  next.immunity = Math.max(0, state.immunity - dt)
  if (!next.immunity) {
    for (const o of course.obstacles) {
      if (o.s - o.radius > next.s) break // sorted, disjoint bands
      if (o.s + o.radius < state.s || distanceToSegment(o, state, next) > o.radius) continue
      next.tucking = false
      next.speed *= m.hitSpeed
      next.stumble = handling.stumbleRecovery
      next.immunity = next.stumble + m.immunity
      next.edge = next.vx = 0
      const direction = Math.sign(next.x - o.x) || Math.sign(course.center(next.s) - o.x) || 1
      next.x = o.x + direction * (o.radius + m.push)
      break
    }
  }
  next.elapsed += dt
  if (next.s >= course.length) {
    next.elapsed = next.finishTime = state.elapsed + dt * crossing(course.length)
    next.x = xAt(course.length)
    next.s = course.length
  }
  return next
}
