import { getControlProfile, type SkierClass } from '../skier'
import { CLASSES, CONTACT, DRIVER as d, MOTION, OPPONENTS, STEP } from './config'
import { firstAt } from './course'
import { getHandling, turnRate } from './handling'
import { initialState } from './physics'
import { createRng } from './rng'
import type { Course, Driver, Handling, Input, Racer, RacerState } from './types'

export const NAMES = ['Min', 'Liv', 'Arlo', 'Noor', 'Pia', 'Kai', 'Hugo', 'Ren', 'Iris', 'Sasha']

export function createDriver(level: SkierClass, course: Course, seed: number): Driver {
  const random = createRng(seed)
  const { skill, error, hesitation } = CLASSES[level]
  const targets = course.gates.map(() => {
    const late = random() < Math.max(d.minLapse, d.lapse * (1 - skill))
    const offset = (2 * random() - 1) * error
    return { error: late ? Math.sign(offset) * d.wide * error : offset, delay: late ? d.late : random() * hesitation }
  })
  return { skill, targets, reaction: Math.round((d.decision + random() * hesitation / 3) / STEP) }
}

export function createOpponents(level: SkierClass, course: Course, seed: number): Racer[] {
  const random = createRng(~seed)
  const names = [...NAMES]
  const [low, high] = CLASSES[level].ability
  const roll = (min = low) => min + (high - min) * random()
  return Array.from({ length: OPPONENTS }, (_, i) => {
    const profile = getControlProfile({ speed: roll(CLASSES[level].minSpeedAbility), balance: roll(), turning: roll(), stamina: roll(), strength: roll() })
    const name = names.splice(Math.floor(random() * names.length), 1)[0]!
    return {
      id: i + 1, name, state: initialState(), handling: getHandling(profile),
      driver: createDriver(level, course, Math.floor(random() * 2 ** 32)),
    }
  })
}

export function aiInput(state: RacerState, handling: Handling, course: Course, driver: Driver, field: readonly Racer[] = []): Input {
  if (Math.round(state.elapsed / STEP) % driver.reaction) return state.lastInput
  const { s, x, vs, heading, nextGate } = state
  const gate = course.gates[nextGate]
  const plan = driver.targets[nextGate]
  const finish = { s: course.length, x: course.center(course.length) }
  const distance = (gate ?? finish).s - s
  // Late drivers run wide, then correct as the flags approach.
  const remaining = distance / ((gate ?? finish).s - (course.gates[nextGate - 1]?.s ?? 0))
  const wide = plan ? d.wander * plan.delay * remaining ** 2 : 0
  const target = gate && plan ? gate.x + plan.error * (1 + wide) : finish.x
  const look = Math.max(d.minLook, vs * (d.lookTime - (plan?.delay ?? 0) / 2))
  const after = course.gates[nextGate + 1] ?? finish
  let aim = target
  let ahead = distance
  if (gate && distance < look) {
    aim += (after.x - target) * (look - distance) / (after.s - gate.s)
    ahead = look
  }
  if (state.elapsed < CONTACT.grace && field.length) {
    const lane = x + course.center(s + ahead) - course.center(s)
    aim += (lane - aim) * (1 - state.elapsed / CONTACT.grace)
  }
  const sight = Math.max(d.minSight, vs * (d.horizon * driver.skill - (plan?.delay ?? 0)))
  const end = Math.min(sight, ahead)
  const direct = (aim - x) / ahead
  const hazards: { gap: number, offset: number, width: number }[] = []
  const room = MOTION.skierRadius + d.room * driver.skill
  for (let i = firstAt(course.obstacles, s); i < course.obstacles.length; i++) {
    const o = course.obstacles[i]!
    const gap = o.s - s
    if (gap > end) break
    const width = o.radius + room + (o.axis ? Math.abs(o.axis.x - direct * o.axis.s) : 0)
    if (gap > 0) hazards.push({ gap, offset: o.x - x, width })
  }
  // A confident driver can take a clean lip. Skirt rough snow when there's room.
  for (let i = firstAt(course.features, s); i < course.features.length; i++) {
    const p = course.features[i]!
    const gap = p.s - s
    if (gap > end) break
    if (gap < p.length / 2 || p.kind === 'narrow' || (p.kind === 'drop' && driver.skill > .9)) continue
    const offset = p.x - x
    const detour = p.width / 2 - Math.abs(offset - gap * direct)
    if (detour > 0 && detour < driver.skill * d.margin && gap > vs * d.entry)
      hazards.push({ gap, offset, width: p.width / 2 })
  }
  let passing = false
  const horizon = d.passTime * driver.skill
  const clearance = 2 * CONTACT.radius + d.passRoom * driver.skill - d.assertive * handling.strength
  for (const { state: other } of field) {
    const gap = other.s - s
    if (gap <= 0 || other.protection || other.dnf || other.finishTime !== null) continue
    const closing = vs - other.vs
    if (closing <= 0 || gap > closing * horizon + CONTACT.radius) continue
    const time = Math.min(horizon, gap / closing)
    const distance = Math.max(d.minSight, vs * time)
    const offset = other.x + other.vx * time - x
    const lateral = Math.abs(offset - direct * distance)
    if (lateral < clearance) passing = true
    if (lateral < 2 * clearance) hazards.push({ gap: distance, offset, width: clearance })
  }
  let blocked = false
  const safe = (slope: number) => hazards.every(p => Math.abs(slope * p.gap - p.offset) >= p.width - 1e-6)
  if (!safe(direct)) {
    let best = Infinity
    for (const p of hazards) {
      for (const sign of [-1, 1]) {
        const slope = (p.offset + sign * p.width) / p.gap
        const detour = Math.abs(slope - direct)
        if (detour >= best || !safe(slope)) continue
        if (Math.abs(x + slope * p.gap - course.center(s + p.gap)) > course.halfWidth - room) continue
        best = detour
        aim = x + slope * p.gap
        ahead = p.gap
      }
    }
    blocked = !Number.isFinite(best)
  }
  const rate = turnRate(handling, state.speed)
  const drift = state.edge * rate / handling.edgeResponse
  const lag = driver.skill * driver.skill / handling.grip
  const angle = Math.atan2(aim - x - state.vx * lag, Math.max(1, ahead - vs * lag)) - heading - driver.skill * drift
  const steer = Math.max(-1, Math.min(1, angle / (rate * d.aimTime)))
  const turn = gate ? Math.abs(Math.atan2(after.x - gate.x, after.s - gate.s) - heading) : 0
  const brake = vs > d.minBrake && (blocked || Math.abs(angle) * vs > rate * ahead ||
    distance < vs * d.brakeAhead && turn > rate * d.entry)
  const tuck = !passing && !brake && Math.abs(steer) < d.tuckSteer && Math.abs(state.edge) < d.tuckEdge
    && state.stamina > (state.tucking ? d.reserve : d.resume)
  return { steer, tuck, brake }
}
