import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { createTerrain } from './terrain'
import {
  aiInput, CLASSES, createDriver, createOpponents, createRace, generateCourse, getHandling, initialState,
  stepRace, stepRacer, STEP, TIME_LIMIT, type Course, type Driver, type Handling,
} from './index'

function simulate(course: Course, h: Handling, driver: Driver, start = initialState()) {
  let a = start
  let air = 0, peak = 0, speed = 0, hits = 0, ticks = 0, flying = 0
  while (a.elapsed < TIME_LIMIT && a.finishTime === null) {
    const prev = a
    const input = aiInput(a, h, course, driver)
    a = stepRacer(a, input, h, course)
    if (a.airborne && !prev.airborne) air++
    if (a.impact) hits++
    if (a.airborne) flying++
    peak = Math.max(a.speed, peak)
    speed += a.speed
    ticks++
  }
  if (a.finishTime === null) throw Error('DNF on ' + course.skierClass)
  return { time: a.finishTime, peak, speed: speed / ticks, air, hits, missed: a.missed, flying }
}

const handling = (n: number) => getHandling(getControlProfile({ speed: n, turning: n, balance: n, stamina: n, strength: n }))
const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length
const seeds = Array.from({ length: 32 }, (_, i) => i)

it.each(SKIER_CLASSES)('checks starter performance and upgrades on %s', level => {
  const results = seeds.map(seed => {
    const { course, racers } = createRace({ skierClass: level, seed, playerName: 'Ada',
      playerProfile: getControlProfile({ speed: 10, turning: 10, balance: 10, stamina: 10, strength: 10 }) })
    const player = racers[0]!
    const driver = createDriver('beginner', course, seed + 1000)
    const low = simulate(course, player.handling, driver, player.state).time
    const trainedHandling = handling(level === 'master' || level === 'olympic' ? 95 : 90)
    const high = simulate(course, trainedHandling, driver, player.state).time
    const field = racers.slice(1).map(r => simulate(course, r.handling, r.driver!, r.state))
    const place = (time: number) => 1 + field.filter(t => t.time < time).length
    const trained = simulate(course, trainedHandling, createDriver(level, course, seed + 1000), player.state).time
    const drop = -course.height(course.length, course.center(course.length))
    const pitch = Math.atan(drop / course.length) * 180 / Math.PI
    const base = createTerrain(level, seed)
    let peak = 0
    for (let s = 0; s < course.length; s++) {
      const slope = base.height(s, course.center(s)) - base.height(s + 1, course.center(s + 1))
      peak = Math.max(peak, Math.atan(slope) * 180 / Math.PI)
    }
    const solids = course.obstacles.filter(o => Math.abs(o.x - course.center(o.s)) < course.halfWidth).length
    return { solids, features: course.features.length, drop, pitch, peak, field, low, high,
      place: place(low), trained, trainedPlace: place(trained) }
  })
  const field = results.flatMap(r => r.field)
  const time = mean(field.map(r => r.time))
  const flights = mean(field.map(r => r.air))
  const duration = STEP * mean(field.map(r => r.flying)) / flights
  const top = Math.max(...field.map(r => r.peak))
  const hits = mean(field.map(r => r.hits))
  expect(Math.abs(mean(results.map(r => r.pitch)) - CLASSES[level].slope)).toBeLessThan(1)
  expect(Math.abs(Math.max(...results.map(r => r.peak)) - CLASSES[level].steepest)).toBeLessThan(1)
  if (level === 'beginner' || level === 'intermediate') {
    expect(duration).toBeLessThan(.2)
  } else {
    expect(duration).toBeGreaterThan(.2)
    expect(duration).toBeLessThan(.8)
  }
  expect(hits).toBeLessThan(.25)
  expect(mean(field.map(r => r.missed))).toBeLessThan(.5)
  console.log(level, {
    solids: mean(results.map(r => r.solids)), features: mean(results.map(r => r.features)), hits,
    drop: mean(results.map(r => r.drop)), pitch: mean(results.map(r => r.pitch)),
    maxPitch: Math.max(...results.map(r => r.peak)), time, flights,
    topSpeed: top, meanSpeed: mean(field.map(r => r.speed)),
  })
  const low = mean(results.map(r => r.low))
  const high = mean(results.map(r => r.high))
  const place = mean(results.map(r => r.place))
  const trained = mean(results.map(r => r.trained))
  const trainedPlace = mean(results.map(r => r.trainedPlace))
  expect(high).toBeLessThan(low * .8)
  if (level === 'beginner') {
    expect(low).toBeGreaterThan(50)
    expect(low).toBeLessThan(70)
    expect(place).toBeGreaterThan(3)
    expect(place).toBeLessThan(6)
    expect(new Set(results.map(r => r.place)).size).toBeGreaterThan(2)
  } else expect(place).toBeGreaterThan(6)
  if (level === 'expert') {
    expect(top).toBeGreaterThan(30)
    expect(top).toBeLessThan(33)
  }
  if (level === 'master') {
    expect(top).toBeGreaterThan(34)
    expect(top).toBeLessThan(38)
    expect(time).toBeGreaterThan(75)
    expect(time).toBeLessThan(110)
    expect(trained).toBeGreaterThan(75)
    expect(trainedPlace).toBeLessThan(5)
    // Compare drivers at equal ability on the speed-limited descent.
    expect(high).toBeGreaterThan(trained)
    expect(high).toBeLessThan(115)
  }
})

it('makes each successive AI class faster on a fixed course', () => {
  const course = generateCourse('master', 73)
  let previous = Infinity
  for (const level of SKIER_CLASSES) {
    const times = seeds.map(seed => {
      const opponent = createOpponents(level, course, seed)[1]! // the first is the front-runner
      return simulate(course, opponent.handling, opponent.driver!).time
    })
    // Olympic rivals sit near the ability cap, so their step is smaller.
    expect(mean(times)).toBeLessThan(previous * (level === 'olympic' ? .975 : .95))
    previous = mean(times)
  }
})

it('steers around a tree on the direct approach and returns to the gate', () => {
  const tree = { s: 35, x: 0, radius: 1.5, kind: 'tree' as const, solid: true as const, hardness: .9, height: 6 }
  const course = { ...generateCourse('advanced', 2), center: () => 0, ice: [], length: 90,
    gates: [{ s: 60, x: 0, width: 7 }], obstacles: [tree] }
  const driver = createDriver('master', course, 42)
  driver.targets[0]!.error = 0
  const run = simulate(course, handling(60), driver)
  expect(run.hits).toBe(0)
  expect(run.missed).toBe(0)
})

it('reduces impacts with driver skill at equal ability on the same dense courses', () => {
  const courses = Array.from({ length: 96 }, (_, seed) => generateCourse('master', seed))
  const hits = SKIER_CLASSES.map(level => mean(courses.map((course, i) =>
    simulate(course, handling(65), createDriver(level, course, i + 300)).hits)))
  console.log('Same course hits', hits)
  expect(hits[0]).toBeGreaterThan(0)
  for (let i = 1; i < hits.length; i++) expect(hits[i]!).toBeLessThanOrEqual(hits[i - 1]!)
  expect(hits[4]!).toBeLessThan(hits[0]! / 4)
  expect(hits.at(-1)!).toBeLessThan(hits[0]! / 4)
})

it('keeps a shared eight-skier tick inexpensive on master', () => {
  let race = createRace({ skierClass: 'master', seed: 15, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 88, balance: 88, stamina: 88, strength: 88, turning: 88 }) })
  race.phase = 'racing'
  const ticks = 3600
  const start = performance.now()
  for (let i = 0; i < ticks; i++) race = stepRace(race, { steer: 0, brake: false, tuck: true })
  const cost = (performance.now() - start) / ticks
  console.log('Eight racers ms/tick', cost)
  expect(race.racers.every(r => r.state.elapsed > 59 && !r.state.finishTime)).toBe(true)
  expect(cost).toBeLessThan(.3)
})

it('picks the open side of a cluster and brakes for a closed passage', () => {
  const tree = { s: 18, x: 0, kind: 'tree', radius: .3, height: 6, hardness: .9, solid: true } as const
  const course = { ...generateCourse('master', 5), center: () => 0, features: [],
    gates: [{ s: 60, x: 0, width: 7 }], obstacles: [tree, { ...tree, x: -2 }] }
  const driver = createDriver('master', course, 5)
  driver.targets[0]!.error = 0
  const state = { ...initialState(), vs: 20, speed: 20 }
  const input = () => aiInput(state, handling(90), course, driver)
  expect(input().steer).toBeGreaterThan(0)
  course.obstacles[1] = { ...tree, x: 2 }
  expect(input().steer).toBeLessThan(0)
  course.halfWidth = 2
  expect(input().brake).toBe(true)
})

it('plans a pass on the open side of a fallen skier and keeps moving', () => {
  const course = { ...generateCourse('master', 5), center: () => 0, obstacles: [], features: [], ice: [],
    gates: [{ s: 60, x: 0, width: 7 }], length: 90 }
  const driver = createDriver('master', course, 42)
  driver.targets[0]!.error = 0
  const h = handling(90)
  const rival = createOpponents('master', course, 7)[0]!
  Object.assign(rival.state, { s: 18, fall: { source: 'skier', duration: 2, time: 1 } })
  for (const side of [-1, 1]) {
    rival.state.x = .2 * side
    let state = { ...initialState(), vs: 20, speed: 20 }
    const decide = () => aiInput(state, h, course, driver, [rival])
    expect(decide().steer * side).toBeLessThan(0)
    expect(aiInput(state, h, course, { ...driver, skill: .5 }, [rival]).steer).toBe(0)
    while (state.s < 20 && state.elapsed < 2) {
      state = stepRacer(state, decide(), h, course)
      expect(Math.hypot(state.s - rival.state.s, state.x - rival.state.x)).toBeGreaterThan(.9)
    }
    expect(state.s).toBeGreaterThanOrEqual(20)
  }
})

it('leaves room at the poles and queues for a pass that would meet at a tight gate', () => {
  const gate = { s: 60, x: 0, width: CLASSES.master.gateWidth }
  const course = { ...generateCourse('master', 5), center: () => 0, obstacles: [], features: [],
    gates: [gate], length: 100 }
  const driver = createDriver('master', course, 42)
  const narrow = Math.abs(driver.targets[0]!.error)
  driver.reaction = 1
  const h = handling(95)
  const rival = createOpponents('master', course, 7)[0]!
  const state = { ...initialState(), elapsed: 5, s: 45, vs: 25, speed: 25 }
  Object.assign(rival.state, { s: 48, vs: 20, x: .2 })
  driver.targets[0]!.error = 0
  const decide = () => aiInput(state, h, course, driver, [rival])
  expect(decide()).toEqual({ steer: 0, brake: true, tuck: false })
  gate.s = 90
  expect(decide().steer).toBeLessThan(0)
  gate.s = 60
  gate.width = CLASSES.beginner.gateWidth
  expect(decide().steer).toBeLessThan(0)
  expect(Math.abs(createDriver('master', course, 42).targets[0]!.error)).toBeGreaterThan(narrow)
})
