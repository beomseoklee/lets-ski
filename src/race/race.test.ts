import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { courseConfig, SLOPES } from './slopes'
import { CLASSES, CONTACT, COUNTDOWN, createRace, fall, MISS_PENALTY, standings, START_SPACING, STEP, stepField, stepRace, TIME_LIMIT } from './index'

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

it.each(SKIER_CLASSES)('replays the entire interacting field independently of array order on %s', skierClass => {
  const start = createRace({ ...options, skierClass })
  start.phase = 'racing'
  const run = (reverse: boolean) => {
    let race = start
    while (race.phase !== 'finished') {
      if (reverse) race = { ...race, racers: [...race.racers].reverse() }
      race = stepRace(race, { ...idle, tuck: true })
    }
    return race
  }
  const final = run(false)
  expect(run(true)).toEqual(final)
  expect(run(false)).toEqual(final)
  expect(start.racers.every(r => !r.state.elapsed && !r.state.falls)).toBe(true)
  expect(stepRace(final, idle)).toBe(final)
})

function pair(elapsed = CONTACT.merge + .1) {
  const race = createRace(options)
  race.phase = 'racing'
  race.course.obstacles = []
  race.course.ice = []
  race.course.gates = []
  race.course.center = () => 0
  race.course.surface = () => ({ y: 0, ds: 0, dx: 0 })
  race.racers.forEach((r, i) => {
    if (r.driver) r.driver.reaction = 7
    r.handling = { ...r.handling, balance: 0, strength: 0 }
    Object.assign(r.state, { elapsed, x: i === 1 ? .8 : i * 2, s: 10, vs: 10, speed: 10 })
  })
  race.racers[0]!.state.vx = 6
  return race
}

it('knocks down both skiers on a crossing hit, resolving a rub once until they separate', () => {
  const race = pair()
  const hit = stepRace(race, idle)
  const rival = hit.racers[1]!.state
  expect(rival.vx).toBeGreaterThan(0)
  expect(rival.fall?.source).toBe('skier')
  expect(hit.racers[0]!.state.falls).toBe(1)
  expect(rival.x - hit.racers[0]!.state.x).toBeCloseTo(2 * CONTACT.radius)
  expect(race.racers[1]!.state.vx).toBe(0)
  const passing = pair()
  passing.racers[0]!.state.x = -3
  expect(stepRace(passing, idle).racers[1]!.state.falls).toBe(0)

  const rubbing = pair()
  rubbing.racers[0]!.state.vx = .1
  const first = stepRace(rubbing, idle)
  expect(first.contacts).toHaveLength(1)
  first.racers[0]!.state.vx = 6
  const again = stepRace(first, idle)
  expect(again.contacts).toEqual(first.contacts)
  expect(again.racers[1]!.state.vx).toBeLessThan(.1)
  expect(again.racers[1]!.state.falls).toBe(0)
  again.racers[0]!.state.x = -2
  const separated = stepRace(again, idle)
  expect(separated.contacts).toHaveLength(0)
  separated.racers[0]!.state.x = .1
  expect(stepRace(separated, idle).racers[1]!.state.falls).toBe(1)
})

it('uses gentle starts, ignores protected racers and only wobbles on hitting a fallen rival', () => {
  const launch = stepRace(pair(CONTACT.merge - STEP), idle)
  expect(launch.racers[1]!.state.vx).toBeGreaterThan(0)
  expect(launch.racers[1]!.state.vx).toBeLessThan(CONTACT.gentle)
  expect(launch.racers.every(r => !r.state.falls && !r.state.stumble)).toBe(true)
  const race = pair()
  const rival = race.racers[1]!
  rival.state.protection = 1
  const through = stepRace(race, idle)
  expect(through.contacts).toHaveLength(0)
  expect(through.racers[1]!.state).toMatchObject({ x: .8, vx: 0, falls: 0 })
  rival.state.protection = 0
  fall(rival.state, rival.handling, 'obstacle')
  rival.state.fall!.time = 1
  const down = stepRace(race, idle)
  expect(down.racers[0]!.state.stumble).toBeGreaterThan(0)
  expect(down.racers[0]!.state.falls).toBe(0)
  expect(down.racers[1]!.state).toMatchObject({ x: .8, vx: 0, falls: 1 })
})

it('slides across the line, leaves contact and resolves the remaining field on the same ticks', () => {
  const race = createRace(options)
  race.phase = 'racing'
  const player = race.racers[0]!
  Object.assign(player.state, { s: race.course.length - .1, speed: 12, vs: 12, elapsed: 5 })
  fall(player.state, player.handling, 'skier')
  Object.assign(race.racers[1]!.state, { s: player.state.s - .25, x: player.state.x, speed: 12, vs: 12, elapsed: 5 })
  const end = stepRace(race, idle)
  let live = stepField(race, idle)
  const crossed = live.racers[0]!.state
  expect(crossed.finishTime).not.toBeNull()
  expect(crossed.falls).toBe(1)
  expect(crossed.fall).not.toBeNull()
  expect(live.contacts).toHaveLength(0)
  while (live.racers.some(r => !r.state.finishTime && !r.state.dnf)) live = stepField(live, idle)
  expect(live.racers[0]!.state).toBe(crossed)
  expect(end.racers).toEqual(live.racers)
  expect(end.standings).toEqual(live.standings)
  expect(end.phase).toBe('finished')
})

it.each(SKIER_CLASSES)('orders finishers by total time on %s', skierClass => {
  for (const seed of [0, 19, 73]) {
    let race = createRace({ ...options, skierClass, seed })
    const course = race.course
    while (race.phase !== 'finished') race = stepRace(race, idle)
    expect(race.course).toBe(course)
    expect(race.racers.some(r => r.state.missed > 0)).toBe(true)
    expect(race.racers.every(r => r.state.finishTime !== null && r.state.s === course.length
      && r.state.nextGate === course.gates.length)).toBe(true)
    const total = ({ state }: typeof race.racers[number]) => state.finishTime! + state.missed * MISS_PENALTY
    const order = [...race.racers].sort((a, b) => total(a) - total(b) || a.state.finishTime! - b.state.finishTime!)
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

it('ranks by total time, with ties to the first across the line, then DNF by distance', () => {
  const { racers, course } = createRace(options)
  const states = [
    { finishTime: 51, missed: 1 }, { finishTime: 53 }, { finishTime: 54 }, { finishTime: 51, missed: 2 },
    { s: 100, dnf: true }, { finishTime: 57 }, { finishTime: 56.99 }, { s: 200, dnf: true },
  ]
  racers.forEach((r, i) => Object.assign(r.state, states[i]))
  const rows = standings(racers.reverse(), course)
  expect(rows.map(row => row.id)).toEqual([1, 0, 2, 6, 3, 5, 7, 4])
  expect(rows[0]).toMatchObject({ place: 1, finishTime: 53, penalty: 0, total: 53 })
  expect(rows[1]).toMatchObject({ place: 2, finishTime: 51, missed: 1, penalty: MISS_PENALTY, total: 51 + MISS_PENALTY })
  expect(rows[7]).toMatchObject({ dnf: true, total: null })
})

it('counts penalties in live places at once and keeps the order steady across the line', () => {
  const { racers, course } = createRace(options)
  const pace = CLASSES[course.skierClass].speed
  const places = () => standings(racers, course).map(row => row.id)
  racers.forEach(({ state }, i) => Object.assign(state, { elapsed: 20, s: 300 - 10 * i }))
  expect(places()).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  // One miss costs as much ground as the shared pace covers in the penalty.
  racers[0]!.state.missed = 1
  expect(places()[Math.ceil(MISS_PENALTY * pace / 10) - 1]).toBe(0)
  const order = places()
  for (const { state } of racers) state.s += course.length - 300 - .01
  expect(places()).toEqual(order)
  const { state } = racers[0]!
  Object.assign(state, { finishTime: state.elapsed + .01 / pace, s: course.length })
  expect(places()).toEqual(order)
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

it.each(SLOPES)('shares the Olympic %s layout with all seven rivals', slope => {
  const race = createRace({ ...options, skierClass: 'olympic', slope })
  const config = courseConfig('olympic', slope)
  expect(race.course).toMatchObject({ slope, length: 2500, halfWidth: config.halfWidth })
  expect(race.racers).toHaveLength(8)
  for (const rival of race.racers.slice(1)) expect(rival.driver!.targets).toHaveLength(config.gateCount)
})
