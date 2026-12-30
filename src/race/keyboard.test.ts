import { afterAll, expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { turnRate } from './handling'
import { CONTACT, createRace, createRng, getHandling, OPPONENTS, STEP, stepField, stepRacer, TIME_LIMIT, type Race, type Input } from './index'

const results: Record<string, Record<string, number>> = {}
afterAll(() => console.table(results))

const profile = (n: number) => getControlProfile({ speed: n, turning: n, balance: n, stamina: n, strength: n })

function stats() {
  return { contacts: 0, startContacts: 0, gateContacts: 0, wobble: 0, skier: 0, hits: 0, brush: 0, obstacle: 0, landing: 0,
    startFalls: 0, finishes: 0, seconds: 0, falls: 0, misses: 0, passes: 0, playerSkierFalls: 0 }
}

function measure(before: Race, after: Race, ai: ReturnType<typeof stats>) {
  const previous = before.racers[0]!.state
  const player = after.racers[0]!.state
  if (player.elapsed <= CONTACT.grace && player.falls)
    throw Error('Player fell during the start')
  if (player.falls > previous.falls && player.fall?.source === 'skier') ai.playerSkierFalls++
  for (const key of after.contacts) {
    if (before.contacts.includes(key)) continue
    const sides = key < after.racers.length ? 1 : 2
    ai.contacts += sides
    if (player.elapsed <= CONTACT.grace) ai.startContacts += sides
    for (const id of [Math.floor(key / after.racers.length), key % after.racers.length]) {
      if (id && after.course.gates.some(g => Math.abs(g.s - after.racers[id]!.state.s) < 1)) ai.gateContacts++
    }
  }
  for (let i = 1; i < after.racers.length; i++) {
    const a = before.racers[i]!.state, b = after.racers[i]!.state
    if (a === b) continue
    if (player.elapsed > CONTACT.grace && previous.s < a.s && player.s > b.s) ai.passes++
    if (b.finishTime !== null) {
      ai.finishes++
      ai.misses += b.missed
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
      if (b.elapsed <= CONTACT.merge && b.fall!.source === 'skier') ai.startFalls++
    }
  }
}

// Give the first skier we'll catch in the next second two metres of room.
function passOffset(race: Race) {
  const player = race.racers[0]!.state
  let soonest = 1
  let shift = 0
  for (const { state: other } of race.racers) {
    if (other.s <= player.s || other.vs >= player.vs || other.protection || other.finishTime !== null) continue
    const time = (other.s - player.s) / (player.vs - other.vs)
    if (time > soonest) continue
    const offset = player.x - other.x + (player.vx - other.vx) * time
    if (Math.abs(offset) >= 1.5) continue
    soonest = time
    shift = offset < 0 ? -2 : 2
  }
  return shift
}

// Watch the next flags, estimate the turn already in progress, and react to what was
// visible 200 ms ago. Reconsider keys every tenth of a second.
function run(race: Race, ability: number, ai?: ReturnType<typeof stats>, steerKeys = true) {
  const { course, seed } = race
  const h = getHandling(profile(ability))
  const random = createRng(seed + 500)
  const idle = { steer: 0, brake: false, tuck: false }
  const pending: Input[] = [idle, idle]
  // Up to 1.5 m off centre, or 1.3 m in Olympic gates, which leave only 1.75 m a side.
  const aim = course.gates.map(g => (random() - .5) * Math.min(3, .75 * g.width))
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
      const shift = ai ? passOffset(race) : 0
      const target = gate ? gate.x + aim[state.nextGate]! + exit * (ahead - distance) : course.center(course.length)
      const rate = turnRate(h, state.speed)
      const drift = rate * (state.edge / h.edgeResponse + (pending[0]!.steer + pending[1]!.steer) * .09)
      const error = Math.atan2(target + shift - state.x - state.vx * .25 + random() - .5, ahead - state.vs * .25) - state.heading - drift
      const steer = Math.abs(error) > rate * .07 ? Math.sign(error) : 0
      const brake = state.vs > 25 && distance < state.vs && Math.abs(Math.atan(exit) - state.heading) > rate * .9
      const tuck = !shift && !brake && Math.abs(error) < .12 && state.stamina > (input.tuck ? 20 : 45)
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
  // Keep the benchmark independent of opponent tuning.
  const ability = { beginner: 10, intermediate: 38, advanced: 55, expert: 74, master: 95, olympic: 95 }[level]
  const ai = stats()
  const trainedAI = stats()
  let falls = 0, trainedFalls = 0
  const count = 100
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
      trainedFalls += run(trained, 90, trainedAI).falls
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
  const { passes, playerSkierFalls, ...opponents } = ai
  results[level] = {
    ...Object.fromEntries(Object.entries(opponents).map(([key, value]) => [key, +(value / starts).toFixed(3)])),
    ability, place: places / count, podium: podiums / count, playerFalls: falls / count,
    playerMisses: controlled.misses / count, passes: passes / count,
    skierFallsPerPass: +(playerSkierFalls / passes).toFixed(3), time: +(controlled.time / count).toFixed(2),
  }
  expect(ai.finishes).toBe(starts)
  expect(ai.misses / starts).toBeGreaterThanOrEqual(.2)
  // Olympic bends are the tightest, so everyone misses more gates there.
  expect(ai.misses / starts).toBeLessThanOrEqual(level === 'olympic' ? .75 : .6)
  expect(ai.startFalls).toBe(0)
  expect(ai.startContacts / starts).toBeLessThan(.5)
  expect(ai.gateContacts / starts).toBeLessThan(level === 'olympic' ? .55 : .5)
  expect(ai.falls / starts).toBeGreaterThanOrEqual(.1)
  expect(ai.falls / starts).toBeLessThanOrEqual(.6)
  expect(ai.skier).toBeGreaterThan(0)
  // Expert and better rivals can clear every solid obstacle.
  if (level === 'beginner' || level === 'intermediate' || level === 'advanced') expect(ai.hits).toBeGreaterThan(0)
  // This player predicts drift exactly, so trained classes reward it above a casual racer's 30-45%.
  const target = { beginner: .35, intermediate: .6, advanced: .8, expert: .7, master: .8, olympic: .45 }[level]
  expect(Math.abs(podiums / count - target)).toBeLessThanOrEqual(.13)
  if (level === 'advanced' || level === 'expert' || level === 'master' || level === 'olympic') {
    expect(controlled.misses / count).toBeLessThan(level === 'olympic' ? 4 : level === 'master' ? 2.5 : 1)
    expect(places / count).toBeLessThan(5)
  }
  expect(controlled.misses).toBeLessThan(idle.misses * .6)
  expect(controlled.crashes).toBeLessThan(idle.crashes * .6)
  expect(controlled.crashes / count).toBeLessThan(1)
  const low = totals.get(10)!
  for (const n of [60, 90]) {
    const high = totals.get(n)!
    expect(high.misses / count).toBeLessThan(level === 'olympic' ? 4 : 3)
    expect(high.crashes / count).toBeLessThan(1)
    expect(high.time).toBeLessThan(low.time)
  }
  if (level === 'beginner') {
    results[level]!.trainedFalls = trainedFalls / count
    results[level]!.trainedPasses = trainedAI.passes / count
    results[level]!.trainedSkierFallsPerPass = +(trainedAI.playerSkierFalls / trainedAI.passes).toFixed(3)
    expect(falls / count).toBeGreaterThanOrEqual(.15)
    expect(falls / count).toBeLessThanOrEqual(.45)
    expect(trainedFalls / count).toBeLessThanOrEqual(.2)
    expect(trainedAI.finishes).toBe(starts)
    expect(trainedAI.startFalls).toBe(0)
    expect(trainedAI.passes).toBeGreaterThan(0)
    expect(passes).toBeGreaterThan(0)
    expect(trainedFalls / trainedAI.passes).toBeLessThan(falls / passes)
    expect(trainedAI.playerSkierFalls / trainedAI.passes).toBeLessThan(playerSkierFalls / passes)
    expect(low.misses / count).toBeLessThan(2)
    expect(places / count).toBeGreaterThan(3)
    expect(places / count).toBeLessThan(6)
  }
}, 30000)
