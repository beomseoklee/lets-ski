import { afterAll, expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { turnRate } from './handling'
import { CLASSES, CONTACT, createRace, createRng, getHandling, OPPONENTS, STEP, stepField, stepRacer, TIME_LIMIT, type Race, type Input } from './index'

const results: Record<string, Record<string, number>> = {}
afterAll(() => console.table(results))

const profile = (n: number) => getControlProfile({ speed: n, turning: n, balance: n, stamina: n, strength: n })

function stats() {
  return { contacts: 0, startContacts: 0, wobble: 0, skier: 0, hits: 0, brush: 0, obstacle: 0, landing: 0,
    startFalls: 0, finishes: 0, seconds: 0, falls: 0 }
}

function measure(before: Race, after: Race, ai: ReturnType<typeof stats>) {
  if (after.racers[0]!.state.elapsed <= CONTACT.grace && after.racers[0]!.state.falls)
    throw Error('Player fell during the start')
  for (const key of after.contacts) {
    if (before.contacts.includes(key)) continue
    const sides = key < after.racers.length ? 1 : 2
    ai.contacts += sides
    if (after.racers[0]!.state.elapsed <= CONTACT.grace) ai.startContacts += sides
  }
  for (let i = 1; i < after.racers.length; i++) {
    const a = before.racers[i]!.state, b = after.racers[i]!.state
    if (a === b) continue
    if (b.finishTime !== null) {
      ai.finishes++
      ai.seconds += b.finishTime
    }
    if (b.impact) ai.hits++
    if (b.stumble > a.stumble) {
      if (b.impact) ai.brush++
      else ai.wobble++
    }
    if (b.falls > a.falls) {
      ai.falls++
      ai[b.fall!.source]++
      if (b.elapsed <= CONTACT.grace) ai.startFalls++
    }
  }
}

// Watch the next flags, estimate the turn already in progress, and react to what was
// visible 200 ms ago. Reconsider keys every tenth of a second.
function run(race: Race, ability: number, ai?: ReturnType<typeof stats>, steerKeys = true) {
  const { course, seed } = race
  const h = getHandling(profile(ability))
  const random = createRng(seed + 500)
  const idle = { steer: 0, brake: false, tuck: false }
  const pending: Input[] = [idle, idle]
  const aim = course.gates.map(() => (random() - .5) * 3)
  let input = idle
  let state = race.racers[0]!.state
  let crashes = 0
  for (let tick = 0; state.finishTime === null && state.elapsed < TIME_LIMIT; tick++) {
    if (steerKeys && tick % 6 === 0) {
      const gate = course.gates[state.nextGate]
      const next = course.gates[state.nextGate + 1]
      const distance = gate ? gate.s - state.s : course.length - state.s
      const ahead = Math.max(distance, state.vs * .62, 6)
      const exit = gate && next ? (next.x - gate.x) / (next.s - gate.s) : 0
      const target = gate ? gate.x + aim[state.nextGate]! + exit * (ahead - distance) : course.center(course.length)
      const rate = turnRate(h, state.speed)
      const drift = rate * (state.edge / h.edgeResponse + (pending[0]!.steer + pending[1]!.steer) * .09)
      const error = Math.atan2(target - state.x - state.vx * .25 + random() - .5, ahead - state.vs * .25) - state.heading - drift
      const steer = Math.abs(error) > rate * .07 ? Math.sign(error) : 0
      const brake = state.vs > 25 && distance < state.vs && Math.abs(Math.atan(exit) - state.heading) > rate * .9
      const tuck = !brake && Math.abs(error) < .12 && state.stamina > (input.tuck ? 20 : 45)
      pending.push({ steer, tuck, brake })
      input = pending.shift()!
    }
    if (ai) {
      const before = race
      race = stepField(race, input)
      measure(before, race, ai)
    }
    const next = ai ? race.racers[0]!.state : stepRacer(state, input, h, course, STEP, seed)
    if (next.impact) crashes++
    state = next
  }
  while (ai && race.racers.some(r => r.state.finishTime === null && !r.state.dnf)) {
    const before = race
    race = stepField(race, idle)
    measure(before, race, ai)
  }
  expect(state.finishTime).not.toBeNull()
  return { falls: state.falls, misses: state.missed, crashes, time: state.finishTime!, place: race.standings.find(r => r.id === 0)!.place }
}

it.each(SKIER_CLASSES)('rewards control with delayed digital keys on %s', level => {
  const [lowAbility, highAbility] = CLASSES[level].ability
  const ability = (lowAbility + highAbility) / 2
  const ai = stats()
  let falls = 0, trainedFalls = 0
  const count = 40
  const totals = new Map<number, { misses: number, crashes: number, time: number }>()
  const idle = { crashes: 0, misses: 0 }
  let places = 0
  let podiums = 0
  for (let seed = 0; seed < count; seed++) {
    const race = createRace({ skierClass: level, seed, playerName: 'Ada',
      playerProfile: profile(ability) })
    race.phase = 'racing'
    race.countdown = 0
    if (level === 'beginner') {
      const trained = createRace({ skierClass: level, seed, playerName: 'Ada', playerProfile: profile(90) })
      trained.phase = 'racing'
      trainedFalls += run(trained, 90, stats()).falls
    }
    for (const n of new Set([10, 60, 90, ability])) {
      const result = run(race, n, n === ability ? ai : undefined)
      if (n === ability) {
        falls += result.falls
        const straight = run(race, n, undefined, false)
        idle.crashes += straight.crashes
        idle.misses += straight.misses
        places += result.place
        if (result.place <= 3) podiums++
      }
      const row = totals.get(n) ?? { misses: 0, crashes: 0, time: 0 }
      row.misses += result.misses
      row.crashes += result.crashes
      row.time += result.time
      totals.set(n, row)
    }
  }
  const controlled = totals.get(ability)!
  const starts = count * OPPONENTS
  results[level] = {
    ...Object.fromEntries(Object.entries(ai).map(([key, value]) => [key, +(value / starts).toFixed(3)])),
    podium: podiums / count, playerFalls: falls / count,
  }
  expect(ai.finishes).toBe(starts)
  expect(ai.startFalls).toBe(0)
  expect(ai.startContacts / starts).toBeLessThan(.5)
  expect(ai.falls / starts).toBeGreaterThanOrEqual(.5)
  expect(ai.falls / starts).toBeLessThanOrEqual(1)
  if (level === 'advanced' || level === 'expert' || level === 'master') {
    expect(controlled.misses / count).toBeLessThan(.75)
    expect(places / count).toBeLessThan(5)
    expect(podiums / count).toBeGreaterThanOrEqual(.3)
    expect(podiums / count).toBeLessThanOrEqual(.5)
  }
  expect(controlled.misses).toBeLessThan(idle.misses * .6)
  expect(controlled.crashes).toBeLessThan(idle.crashes * .6)
  expect(controlled.crashes / count).toBeLessThan(1)
  const low = totals.get(10)!
  for (const n of [60, 90]) {
    const high = totals.get(n)!
    expect(high.misses / count).toBeLessThan(3)
    expect(high.crashes / count).toBeLessThan(1)
    expect(high.time).toBeLessThan(low.time)
  }
  if (level === 'beginner') {
    results[level]!.trainedFalls = trainedFalls / count
    expect(falls / count).toBeGreaterThanOrEqual(.75)
    expect(falls / count).toBeLessThanOrEqual(1.25)
    expect(trainedFalls / count).toBeLessThanOrEqual(.2)
    expect(podiums / count).toBeGreaterThanOrEqual(.25)
    expect(podiums / count).toBeLessThanOrEqual(.4)
    expect(low.misses / count).toBeLessThan(2)
    expect(places / count).toBeGreaterThan(3)
    expect(places / count).toBeLessThan(6)
  } else expect(podiums / count).toBeGreaterThanOrEqual(.25)
}, 30000)
