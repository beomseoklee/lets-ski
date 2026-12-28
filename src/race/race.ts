import type { SkierClass } from '../skier'
import { aiInput, createOpponents } from './ai'
import { COUNTDOWN, STEP, TIME_LIMIT } from './config'
import { generateCourse } from './course'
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
  const racers = race.racers.map(r => advance(r, race.course, dt, playerInput))
  const player = racers[0]!.state
  const done = player.dnf || player.finishTime !== null
  if (done) {
    // Independent runs can be completed one at a time.
    for (let i = 1; i < racers.length; i++) {
      let r = racers[i]!
      while (!r.state.dnf && r.state.finishTime === null) r = advance(r, race.course, dt, playerInput)
      racers[i] = r
    }
  }
  return { ...race, racers, standings: standings(racers), phase: done ? 'finished' : 'racing' }
}
