import { getControlProfile, type SkierClass } from '../skier'
import { CLASSES, DRIVER as d, OPPONENTS } from './config'
import { getHandling, turnRate } from './handling'
import { initialState } from './physics'
import { createRng } from './rng'
import type { Course, Driver, Handling, Input, Racer, RacerState } from './types'

export const NAMES = ['Min', 'Liv', 'Arlo', 'Noor', 'Pia', 'Kai', 'Hugo', 'Ren', 'Iris', 'Sasha']

export function createDriver(level: SkierClass, course: Course, seed: number): Driver {
  const random = createRng(seed)
  const { skill, error, hesitation } = CLASSES[level]
  const targets = course.gates.map(() => ({ error: (2 * random() - 1) * error, delay: random() * hesitation }))
  return { skill, targets }
}

export function createOpponents(level: SkierClass, course: Course, seed: number): Racer[] {
  const random = createRng(~seed)
  const names = [...NAMES]
  const [low, high] = CLASSES[level].ability
  const roll = () => low + (high - low) * random()
  return Array.from({ length: OPPONENTS }, (_, i) => {
    const profile = getControlProfile({ speed: roll(), balance: roll(), turning: roll(), stamina: roll(), strength: roll() })
    const name = names.splice(Math.floor(random() * names.length), 1)[0]!
    return {
      id: i + 1, name, state: initialState(), handling: getHandling(profile),
      driver: createDriver(level, course, Math.floor(random() * 2 ** 32)),
    }
  })
}

export function aiInput(state: RacerState, handling: Handling, course: Course, driver: Driver): Input {
  const { s, x, vs, heading, nextGate } = state
  const gate = course.gates[nextGate]
  const plan = driver.targets[nextGate]
  const finish = { s: course.length, x: course.center(course.length) }
  const distance = (gate ?? finish).s - s
  const target = gate && plan ? gate.x + plan.error : finish.x
  const look = Math.max(d.minLook, vs * (d.lookTime - (plan?.delay ?? 0) / 2))
  const after = course.gates[nextGate + 1] ?? finish
  let aim = target
  let ahead = distance
  if (gate && distance < look) {
    aim += (after.x - target) * (look - distance) / (after.s - gate.s)
    ahead = look
  }
  for (const o of course.obstacles) {
    const gap = o.s - s
    if (gap > look * d.avoid) break
    if (gap <= 0 || gap > distance) continue
    const offset = x + (target - x) * gap / distance - o.x
    if (Math.abs(offset) < o.radius + d.margin) {
      aim = o.x + Math.sign(offset || target - o.x || 1) * (o.radius + d.margin)
      ahead = gap
      break
    }
  }
  const rate = turnRate(handling, state.speed)
  const drift = state.edge * rate / handling.edgeResponse
  const angle = Math.atan2(aim - x, ahead) - heading - driver.skill * drift
  const steer = Math.max(-1, Math.min(1, angle / (rate * d.aimTime)))
  const turn = gate ? Math.abs(Math.atan2(after.x - gate.x, after.s - gate.s) - heading) : 0
  const brake = vs > d.minBrake && (Math.abs(angle) * vs > rate * ahead ||
    distance < vs * d.brakeAhead && turn > rate * d.entry)
  const tuck = !brake && state.stamina > (state.tucking ? d.reserve : d.resume) && Math.abs(steer) < d.tuckSteer
  return { steer, tuck, brake }
}
