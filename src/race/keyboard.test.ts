import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { turnRate } from './handling'
import { createRace, createRng, getHandling, stepRace, stepRacer, TIME_LIMIT, type Race, type Input } from './index'

// Watch the next flags, estimate the turn already in progress, and react to what was
// visible 200 ms ago. Reconsider keys every tenth of a second.
function run(race: Race, ability: number, seed: number, compete: boolean, steerKeys = true) {
  const { course } = race
  const h = getHandling(getControlProfile({ speed: ability, turning: ability, balance: ability, stamina: ability, strength: ability }))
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
    // Only the class-level attempt needs a full field for podium measurements.
    if (compete) race = stepRace(race, input)
    const next = compete ? race.racers[0]!.state : stepRacer(state, input, h, course)
    if (next.stumble > state.stumble) crashes++
    state = next
  }
  expect(state.finishTime).not.toBeNull()
  return { misses: state.missed, crashes, time: state.finishTime!, place: race.standings.find(r => r.id === 0)!.place }
}

it.each(SKIER_CLASSES)('rewards control with delayed digital keys on %s', level => {
  const i = SKIER_CLASSES.indexOf(level)
  const ability = [10, 30, 48, 68, 88][i]!
  const count = 40
  const totals = new Map<number, { misses: number, crashes: number, time: number }>()
  const idle = { crashes: 0, misses: 0 }
  let places = 0
  let podiums = 0
  for (let seed = 0; seed < count; seed++) {
    const race = createRace({ skierClass: level, seed, playerName: 'Ada',
      playerProfile: getControlProfile({ speed: ability, turning: ability, balance: ability, stamina: ability, strength: ability }) })
    race.phase = 'racing'
    race.countdown = 0
    for (const n of new Set([10, 60, 90, ability])) {
      const result = run(race, n, seed, n === ability)
      if (n === ability) {
        const straight = run(race, n, seed, false, false)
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
  console.log(level, { podium: podiums / count, misses: controlled.misses / count, hits: controlled.crashes / count })
  if (level === 'expert' || level === 'master') {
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
    expect(low.misses / count).toBeLessThan(2)
    expect(places / count).toBeGreaterThan(3)
    expect(places / count).toBeLessThan(6)
  } else expect(podiums / count).toBeGreaterThanOrEqual(.25)
})
