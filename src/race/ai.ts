import { getControlProfile, type SkierClass } from '../skier'
import { CLASSES, DRIVER as d, MOTION, OPPONENTS } from './config'
import { getHandling } from './handling'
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
  const gate = course.gates[state.nextGate]
  const plan = driver.targets[state.nextGate]
  const previous = course.gates[state.nextGate - 1]
  const waiting = plan && previous && state.s - previous.s < state.speed * plan.delay
  let target = gate && plan ? gate.x + plan.error : course.center(course.length)
  if (waiting) target = previous.x

  for (const o of course.obstacles) {
    const ahead = o.s - state.s
    if (ahead > d.avoidAhead) break
    if (ahead < 0 || (gate && o.s > gate.s)) continue
    const projected = state.x + (target - state.x) * ahead / ((gate?.s ?? course.length) - state.s)
    if (Math.abs(projected - o.x) < o.radius + d.margin) {
      const side = Math.sign(projected - o.x) || 1
      target = o.x + side * (o.radius + d.margin)
      break
    }
  }
  // Account for residual slide and the time it takes to flatten the skis.
  const carve = Math.max(d.minCarve, Math.min(handling.maxCarve, state.speed * MOTION.carve))
  const drift = state.vx / handling.grip + carve * state.edge / handling.edgeResponse
  const steer = Math.max(-1, Math.min(1, (target - state.x - driver.skill * drift) / (carve * d.aimTime)))
  const tuck = !waiting && state.stamina > (state.tucking ? d.reserve : d.resume) && Math.abs(steer) < d.tuckSteer
  return { steer, tuck, brake: false }
}
