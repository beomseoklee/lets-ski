import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { aiInput, createOpponents, createRng, generateCourse, getHandling, initialState, stepRacer, TIME_LIMIT, type Course, type Input } from './index'

// Watch the next flags, roughly estimate slide, and react to what was
// visible 200 ms ago. Reconsider keys every tenth of a second.
function run(course: Course, ability: number, seed: number) {
  const h = getHandling(getControlProfile({ speed: ability, turning: ability, balance: ability, stamina: ability }))
  const random = createRng(seed + 500)
  const idle = { steer: 0, brake: false, tuck: false }
  const pending: Input[] = [idle, idle]
  const aim = course.gates.map(() => (random() - .5) * 3)
  let input = idle
  let state = initialState()
  let crashes = 0
  for (let tick = 0; state.finishTime === null && state.elapsed < TIME_LIMIT; tick++) {
    if (tick % 6 === 0) {
      const gate = course.gates[state.nextGate]
      const target = gate && gate.s - state.s < 48 ? gate.x + aim[state.nextGate]! : course.center(state.s + 25)
      const error = target - state.x - state.vx * (.3 + random() * .2) + random() - .5
      const steer = Math.abs(error) > 1.2 ? Math.sign(error) : 0
      const tuck = Math.abs(error) < 5 && state.stamina > (input.tuck ? 20 : 45)
      pending.push({ steer, tuck, brake: false })
      input = pending.shift()!
    }
    const next = stepRacer(state, input, h, course)
    if (next.stumble > state.stumble) crashes++
    state = next
  }
  expect(state.finishTime).not.toBeNull()
  return { misses: state.missed, crashes, time: state.elapsed + state.penalty }
}

SKIER_CLASSES.forEach((level, i) => it('rewards control with delayed digital keys on ' + level, () => {
  const ability = [10, 30, 48, 68, 88][i]!
  const count = 40
  const totals = new Map<number, ReturnType<typeof run>>()
  let places = 0
  let podiums = 0
  for (let seed = 0; seed < count; seed++) {
    const course = generateCourse(level, seed)
    let playerTime = 0
    for (const n of new Set([10, 60, 90, ability])) {
      const result = run(course, n, seed)
      if (n === ability) playerTime = result.time
      const row = totals.get(n) ?? { misses: 0, crashes: 0, time: 0 }
      row.misses += result.misses
      row.crashes += result.crashes
      row.time += result.time
      totals.set(n, row)
    }
    let place = 1
    for (const { handling, driver } of createOpponents(level, course, seed)) {
      let state = initialState()
      while (state.finishTime === null && state.elapsed < TIME_LIMIT)
        state = stepRacer(state, aiInput(state, handling, course, driver!), handling, course)
      if (state.finishTime !== null && state.finishTime + state.penalty < playerTime) place++
    }
    places += place
    if (place <= 3) podiums++
  }
  const low = totals.get(10)!
  for (const n of [60, 90]) {
    const high = totals.get(n)!
    expect(high.misses).toBeLessThan(low.misses * .6)
    expect(high.crashes).toBeLessThan(low.crashes * .6)
    expect(high.time).toBeLessThan(low.time)
  }
  if (level === 'beginner') {
    expect(low.misses / count).toBeLessThan(2)
    expect(places / count).toBeGreaterThan(3)
    expect(places / count).toBeLessThan(6)
  } else expect(podiums / count).toBeGreaterThanOrEqual(.25)
}))
