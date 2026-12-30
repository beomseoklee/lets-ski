import type { Slope } from './slopes'
import type { SkierClass } from '../skier'
import { aiInput, createOpponents } from './ai'
import { impactRoll, resolveContact } from './contact'
import { BEAT, CONTACT as c, COUNTDOWN, STEP, TIME_LIMIT } from './config'
import { createRng } from './rng'
import { generateCourse, startLanes } from './course'
import { getHandling } from './handling'
import { fall, initialState, placeRacer, stepRacer } from './physics'
import { standings } from './standings'
import type { ControlProfile, Input, Race, Racer } from './types'

export interface RaceOptions {
  slope?: Slope
  skierClass: SkierClass
  seed: number
  playerName: string
  playerProfile: ControlProfile
}

export function countdownBeat(seconds: number) {
  return Math.ceil(seconds / BEAT - 1e-9)
}

export function createRace({ skierClass, slope, seed, playerName, playerProfile }: RaceOptions): Race {
  const course = generateCourse(skierClass, seed, slope)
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
  return { seed, contacts: [], course, racers, phase: 'countdown', countdown: COUNTDOWN, standings: standings(racers, course) }
}

const finished = (r: Racer) => r.state.dnf || r.state.finishTime !== null

function advance(racer: Racer, race: Race, playerInput: Input): Racer {
  const { state, handling, driver } = racer
  if (finished(racer)) return racer
  const input = driver ? aiInput(state, handling, race.course, driver, race.racers) : playerInput
  const dt = Math.min(STEP, TIME_LIMIT - state.elapsed)
  const next = stepRacer(state, input, handling, race.course, dt, race.seed, racer.id)
  if (TIME_LIMIT - next.elapsed < 1e-9 && next.finishTime === null) {
    next.elapsed = TIME_LIMIT
    next.dnf = true
  }
  return { ...racer, state: next }
}

function side({ state: r, handling: h }: Racer) {
  return { s: r.s, x: r.x, vs: r.vs, vx: r.vx, balance: h.balance, strength: h.strength,
    fallen: !!r.fall, grace: r.elapsed <= c.merge }
}

function apply(racer: Racer, hit: ReturnType<typeof resolveContact>['a']) {
  const { state: r, handling: h } = racer
  r.vs += hit.vs
  r.vx += hit.vx
  if (hit.outcome === 'fall') fall(r, h, 'skier')
  if (hit.outcome === 'wobble') r.stumble = Math.max(r.stumble, c.shake * (1 - h.balance / 2))
}

function collide(racers: Racer[], race: Race) {
  const field = racers.filter(r => !finished(r) && !r.state.protection)
    .sort((a, b) => a.state.s - b.state.s || a.id - b.id)
  const contacts: number[] = []
  const diameter = 2 * c.radius
  for (let i = 0; i < field.length; i++) {
    const a = field[i]!, u = a.state
    for (let j = i + 1; j < field.length; j++) {
      const b = field[j]!, v = b.state
      const ds = v.s - u.s, dx = v.x - u.x
      if (ds > diameter + c.release) break
      if (Math.abs(dx) > diameter + c.release || Math.abs(v.y - u.y) > c.vertical) continue
      const distance = Math.hypot(ds, dx)
      const key = Math.min(a.id, b.id) * racers.length + Math.max(a.id, b.id)
      const open = race.contacts.includes(key)
      if (distance > diameter + (open ? c.release : 0)) continue
      contacts.push(key)
      const down = u.fall || v.fall
      if (!open) {
        const tick = Math.round(u.elapsed / STEP)
        const hit = resolveContact(side(a), side(b), {
          a: impactRoll(race.seed, tick, a.id, b.id), b: impactRoll(race.seed, tick, b.id, a.id),
        }, race.course.skierClass === 'beginner' ? c.beginnerHard : c.skier.hard)
        apply(a, hit.a)
        apply(b, hit.b)
      }
      if (down || distance > diameter) continue
      // Separate across the hill so contact can't skip a gate or the finish line.
      const gap = (Math.sqrt(diameter ** 2 - ds ** 2) - Math.abs(dx)) * (Math.sign(dx) || 1)
      const total = 2 + a.handling.strength + b.handling.strength
      u.x -= gap * (1 + b.handling.strength) / total
      v.x += gap * (1 + a.handling.strength) / total
      placeRacer(u, race.course)
      placeRacer(v, race.course)
    }
  }
  return contacts
}

export function stepField(race: Race, playerInput: Input): Race {
  if (race.racers.some((r, i) => r.id !== i))
    race = { ...race, racers: [...race.racers].sort((a, b) => a.id - b.id) }
  const racers = race.racers.map(r => advance(r, race, playerInput))
  const contacts = collide(racers, race)
  return { ...race, racers, contacts, standings: standings(racers, race.course) }
}

// Call once per fixed tick. All inputs and prior snapshots remain reusable.
export function stepRace(race: Race, playerInput: Input): Race {
  if (race.phase === 'finished') return race
  if (race.phase === 'countdown') {
    const remaining = race.countdown - STEP
    return remaining > 1e-9 ? { ...race, countdown: remaining } : { ...race, phase: 'racing', countdown: 0 }
  }
  let next = stepField(race, playerInput)
  if (!finished(next.racers[0]!)) return next
  while (!next.racers.every(finished)) next = stepField(next, playerInput)
  return { ...next, phase: 'finished' }
}
