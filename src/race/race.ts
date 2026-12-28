import type { SkierClass } from '../skier'
import { aiInput, createOpponents } from './ai'
import { COUNTDOWN, STEP, TIME_LIMIT } from './config'
import { createRng } from './rng'
import { generateCourse, startLanes } from './course'
import { getHandling } from './handling'
import { initialState, stepRacer } from './physics'
import { standings } from './standings'
import type { ControlProfile, Course, Input, Race, Racer } from './types'

export interface RaceOptions {
  skierClass: SkierClass
  seed: number
  playerName: string
  playerProfile: ControlProfile
}

export function createRace({ skierClass, seed, playerName, playerProfile }: RaceOptions): Race {
  const course = generateCourse(skierClass, seed)
  const player = { id: 0, name: playerName, handling: getHandling(playerProfile), state: initialState(), driver: null }
  const racers = [player, ...createOpponents(skierClass, course, seed)]
  const lanes = [...startLanes]
  const random = createRng(seed ^ 0x51a7)
  for (let i = lanes.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const lane = lanes[i]!
    lanes[i] = lanes[j]!
    lanes[j] = lane
  }
  racers.forEach((r, i) => { r.state.x = course.center(0) + lanes[i]! })
  return { course, racers, phase: 'countdown', countdown: COUNTDOWN, standings: standings(racers) }
}

function advance(racer: Racer, course: Course, dt: number, playerInput: Input): Racer {
  const { state, handling, driver } = racer
  if (state.dnf || state.finishTime !== null) return racer
  const input = driver ? aiInput(state, handling, course, driver) : playerInput
  const next = stepRacer(state, input, handling, course, Math.min(dt, TIME_LIMIT - state.elapsed))
  // Absorb accumulated tick rounding at the deadline.
  if (TIME_LIMIT - next.elapsed < 1e-9 && next.finishTime === null) {
    next.elapsed = TIME_LIMIT
    next.dnf = true
  }
  return { ...racer, state: next }
}

// Call once per fixed tick. All inputs and prior snapshots remain reusable.
export function stepRace(race: Race, playerInput: Input, dt = STEP): Race {
  if (race.phase === 'finished' || dt <= 0) return race
  if (race.phase === 'countdown') {
    const remaining = race.countdown - dt
    return remaining > 1e-9 ? { ...race, countdown: remaining } : { ...race, phase: 'racing', countdown: 0 }
  }
  const tick = (field: Racer[]) => field.map(r => advance(r, race.course, dt, playerInput))
  const finished = (r: Racer) => r.state.dnf || r.state.finishTime !== null
  let racers = tick(race.racers)
  const done = finished(racers[0]!)
  // Resolve the remaining shared ticks before returning the prize standings.
  while (done && !racers.every(finished)) racers = tick(racers)
  return { ...race, racers, standings: standings(racers), phase: done ? 'finished' : 'racing' }
}
