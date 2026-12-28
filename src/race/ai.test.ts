import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import {
  aiInput, createDriver, createOpponents, generateCourse, getHandling, initialState,
  stepRacer, TIME_LIMIT, type Course, type Driver, type Handling,
} from './index'

function simulate(course: Course, h: Handling, driver: Driver) {
  let a = initialState()
  while (a.elapsed < TIME_LIMIT && a.finishTime === null) {
    a = stepRacer(a, aiInput(a, h, course, driver), h, course)
  }
  if (a.finishTime === null) throw Error('DNF on ' + course.skierClass)
  return a.finishTime + a.penalty
}

const handling = (n: number) => getHandling(getControlProfile({ speed: n, turning: n, balance: n, stamina: n }))
const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length
const seeds = Array.from({ length: 32 }, (_, i) => i)

it('keeps starters competitive on beginner and rewards upgrades on every course', () => {
  for (const level of SKIER_CLASSES) {
    const results = seeds.map(seed => {
      const course = generateCourse(level, seed)
      const driver = createDriver('beginner', course, seed + 1000)
      const low = simulate(course, handling(10), driver)
      const high = simulate(course, handling(90), driver)
      const field = createOpponents(level, course, seed).map(r => simulate(course, r.handling, r.driver!))
      const place = (time: number) => 1 + field.filter(t => t < time).length
      const trained = simulate(course, handling(90), createDriver(level, course, seed + 1000))
      return { low, high, place: place(low), strongPlace: place(high), trained, trainedPlace: place(trained) }
    })
    const low = mean(results.map(r => r.low))
    const high = mean(results.map(r => r.high))
    const place = mean(results.map(r => r.place))
    const trained = mean(results.map(r => r.trained))
    const trainedPlace = mean(results.map(r => r.trainedPlace))
    console.log(level, { low, high, place, strongPlace: mean(results.map(r => r.strongPlace)), trained, trainedPlace })
    expect(high).toBeLessThan(low * .8)
    if (level === 'beginner') {
      expect(low).toBeGreaterThan(45)
      expect(low).toBeLessThan(70)
      expect(place).toBeGreaterThan(3)
      expect(place).toBeLessThan(6)
      expect(new Set(results.map(r => r.place)).size).toBeGreaterThan(2)
    } else expect(place).toBeGreaterThan(6)
    if (level === 'master') {
      expect(trained).toBeGreaterThan(60)
      expect(trainedPlace).toBeLessThan(5)
      expect(high).toBeGreaterThan(60)
      expect(high).toBeLessThan(90)
    }
  }
})

it('makes each successive AI class faster on a fixed course', () => {
  const course = generateCourse('master', 73)
  let previous = Infinity
  for (const level of SKIER_CLASSES) {
    const times = seeds.map(seed => {
      const opponent = createOpponents(level, course, seed)[0]!
      return simulate(course, opponent.handling, opponent.driver!)
    })
    console.log(level, mean(times))
    expect(mean(times)).toBeLessThan(previous * .95)
    previous = mean(times)
  }
})
