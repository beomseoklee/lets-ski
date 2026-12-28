import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { COUNTDOWN, createRace, standings, START_SPACING, STEP, stepRace, TIME_LIMIT } from './index'

const options = {
  skierClass: 'beginner', seed: 19, playerName: 'Ada',
  playerProfile: getControlProfile({ speed: 10, turning: 10, balance: 10, stamina: 10, strength: 10 }),
} as const
const idle = { steer: 0, brake: false, tuck: false }

it.each(SKIER_CLASSES)('starts all eight on one tick in seeded lanes on %s', skierClass => {
  let race = createRace({ ...options, skierClass })
  const { course, racers } = race
  expect(racers).toHaveLength(8)
  const lanes = racers.map(r => r.state.x)
  expect(createRace({ ...options, skierClass }).racers.map(r => r.state.x)).toEqual(lanes)
  const playerLanes = new Set(Array.from({ length: 64 }, (_, seed) =>
    createRace({ ...options, skierClass, seed }).racers[0]!.state.x))
  expect(playerLanes.size).toBe(8)
  lanes.sort((a, b) => a - b).forEach((x, i) => {
    expect(x).toBeCloseTo(course.center(0) + (i - 3.5) * START_SPACING)
    expect(Math.abs(x - course.center(0))).toBeLessThan(course.halfWidth)
  })
  for (let i = 0; i < COUNTDOWN / STEP; i++) {
    expect(race.phase).toBe('countdown')
    race = stepRace(race, idle)
  }
  expect(race.phase).toBe('racing')
  expect(race.racers.every(r => r.state.elapsed === 0 && r.state.s === 0)).toBe(true)
  race = stepRace(race, idle)
  expect(race.course).toBe(course)
  expect(race.racers.every(r => r.state.elapsed === STEP && r.state.s > 0)).toBe(true)
})

it.each(SKIER_CLASSES)('resolves the same field as normal ticks with different player input on %s', skierClass => {
  let race = createRace({ ...options, skierClass })
  race.phase = 'racing'
  const early = createRace({ ...options, skierClass })
  early.phase = 'racing'
  Object.assign(early.racers[0]!.state, { s: early.course.length - .1, vs: 12, speed: 12 })
  const end = stepRace(early, idle)
  expect(end.phase).toBe('finished')
  expect(early.racers[1]!.state.s).toBe(0)
  expect(stepRace(end, idle)).toBe(end)

  // Keep the player on course so every computer finishes in real time.
  const brake = { steer: 1, tuck: false, brake: true }
  while (race.phase === 'racing' && race.racers.some(r => r.driver && r.state.finishTime === null))
    race = stepRace(race, brake)
  expect(race.phase).toBe('racing')
  expect(end.racers.slice(1)).toEqual(race.racers.slice(1))

  let moving = createRace({ ...options, skierClass })
  const tuck = { ...idle, tuck: true }
  while (moving.phase !== 'finished') moving = stepRace(moving, tuck)
  expect(moving.racers[0]!.state.s).toBeGreaterThan(race.racers[0]!.state.s)
  expect(moving.racers.slice(1)).toEqual(race.racers.slice(1))
})

it.each(SKIER_CLASSES)('orders finishers by crossing time including missed gates on %s', skierClass => {
  for (const seed of [0, 19, 73]) {
    let race = createRace({ ...options, skierClass, seed })
    const course = race.course
    while (race.phase !== 'finished') race = stepRace(race, idle)
    expect(race.course).toBe(course)
    expect(race.racers.some(r => r.state.missed > 0)).toBe(true)
    expect(race.racers.every(r => r.state.finishTime !== null && r.state.s === course.length
      && r.state.nextGate === course.gates.length)).toBe(true)
    const order = [...race.racers].sort((a, b) => a.state.finishTime! - b.state.finishTime!)
    expect(race.standings.map(row => row.id)).toEqual(order.map(r => r.id))
  }
})

it('ends both idle and continuously braking runs within the cap', () => {
  for (const brake of [true, false]) {
    let race = createRace(options)
    for (let i = 0; i <= (TIME_LIMIT + COUNTDOWN) / STEP && race.phase !== 'finished'; i++)
      race = stepRace(race, { ...idle, brake })
    expect(race.phase).toBe('finished')
    const player = race.racers[0]!.state
    expect(player.dnf).toBe(brake)
    if (brake) expect(player.elapsed).toBe(TIME_LIMIT)
  }
})

it('ranks by finish time, then active distance, then DNF with stable bib ties', () => {
  const { racers } = createRace(options)
  const states = [
    { finishTime: 51, missed: 3 }, { finishTime: 53 }, { finishTime: 54 },
    { s: 100, missed: 30 }, { s: 99 }, { s: 200, dnf: true }, { s: 99 }, { s: 0 },
  ]
  racers.forEach((r, i) => Object.assign(r.state, states[i]))
  const rows = standings(racers.reverse())
  expect(rows.map(row => row.id)).toEqual([0, 1, 2, 3, 4, 6, 7, 5])
  expect(rows[1]).toMatchObject({ place: 2, finishTime: 53 })
})

it('caps the remaining field even if nobody else can reach the finish', () => {
  const race = createRace(options)
  race.phase = 'racing'
  for (const r of race.racers) r.state.elapsed = TIME_LIMIT - 2 * STEP
  Object.assign(race.racers[0]!.state, { s: race.course.length - .1, vs: 12, speed: 12 })
  const end = stepRace(race, idle)
  expect(end.phase).toBe('finished')
  expect(end.standings[0]!.dnf).toBe(false)
  expect(end.standings.slice(1).every(row => row.dnf && row.finishTime === null)).toBe(true)
})
