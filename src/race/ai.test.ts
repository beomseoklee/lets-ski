import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import {
  aiInput, createDriver, createOpponents, createRace, generateCourse, getHandling, initialState,
  stepRacer, STEP, TIME_LIMIT, type Course, type Driver, type Handling,
} from './index'

function simulate(course: Course, h: Handling, driver: Driver, start = initialState()) {
  let a = start
  let air = 0, peak = 0, speed = 0, hits = 0, ticks = 0, flying = 0
  while (a.elapsed < TIME_LIMIT && a.finishTime === null) {
    const prev = a
    const input = aiInput(a, h, course, driver)
    a = stepRacer(a, input, h, course)
    if (a.airborne && !prev.airborne) air++
    if (a.stumble > prev.stumble) hits++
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
    const high = simulate(course, handling(90), driver, player.state).time
    const field = racers.slice(1).map(r => simulate(course, r.handling, r.driver!, r.state))
    const place = (time: number) => 1 + field.filter(t => t.time < time).length
    const trained = simulate(course, handling(90), createDriver(level, course, seed + 1000), player.state).time
    const drop = -course.height(course.length, course.center(course.length))
    const pitch = Math.atan(drop / course.length) * 180 / Math.PI
    let peak = 0
    for (let s = 0; s < course.length; s++) {
      const slope = course.height(s, course.center(s)) - course.height(s + 1, course.center(s + 1))
      peak = Math.max(peak, Math.atan(slope) * 180 / Math.PI)
    }
    return { drop, pitch, peak, field, low, high, place: place(low), trained, trainedPlace: place(trained) }
  })
  const field = results.flatMap(r => r.field)
  const time = mean(field.map(r => r.time))
  const flights = mean(field.map(r => r.air))
  const duration = STEP * mean(field.map(r => r.flying)) / flights
  expect(duration).toBeGreaterThan(.2)
  expect(duration).toBeLessThan(.8)
  expect(mean(field.map(r => r.hits))).toBeLessThan(.25)
  expect(mean(field.map(r => r.missed))).toBeLessThan(.5)
  console.log(level, {
    drop: mean(results.map(r => r.drop)), pitch: mean(results.map(r => r.pitch)),
    maxPitch: Math.max(...results.map(r => r.peak)), time, flights,
    topSpeed: Math.max(...field.map(r => r.peak)), meanSpeed: mean(field.map(r => r.speed)),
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
  if (level === 'master') {
    expect(time).toBeGreaterThan(70)
    expect(time).toBeLessThan(110)
    expect(trained).toBeGreaterThan(60)
    expect(trainedPlace).toBeLessThan(5)
    expect(high).toBeGreaterThan(60)
    expect(high).toBeLessThan(90)
  }
})

it('makes each successive AI class faster on a fixed course', () => {
  const course = generateCourse('master', 73)
  let previous = Infinity
  for (const level of SKIER_CLASSES) {
    const times = seeds.map(seed => {
      const opponent = createOpponents(level, course, seed)[0]!
      return simulate(course, opponent.handling, opponent.driver!).time
    })
    expect(mean(times)).toBeLessThan(previous * .95)
    previous = mean(times)
  }
})

it('steers around a tree on the direct approach and returns to the gate', () => {
  const tree = { s: 35, x: 0, radius: 1.5, kind: 'tree' as const }
  const course = { ...generateCourse('advanced', 2), center: () => 0, ice: [], length: 90,
    gates: [{ s: 60, x: 0, width: 7 }], obstacles: [tree] }
  const driver = createDriver('master', course, 42)
  driver.targets[0]!.error = 0
  const run = simulate(course, handling(60), driver)
  expect(run.hits).toBe(0)
  expect(run.missed).toBe(0)
})
