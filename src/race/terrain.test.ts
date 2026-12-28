import { expect, it } from 'vitest'
import { SKIER_CLASSES } from '../skier'
import { generateCourse } from './course'
import { CLASSES } from './config'
import { createTerrain } from './terrain'

it.each(SKIER_CLASSES)('has a level start and smooth metre samples on %s', level => {
  const { surface, height, center } = createTerrain(level, 13)
  const { length, halfWidth } = CLASSES[level]
  const e = .00001
  for (const x of [-6, 0, 6]) expect(surface(0, x)).toMatchObject({ y: 0, dx: 0 })
  for (let i = 0; i <= length; i += 19) {
    const s = i + (i % 2 ? 0 : .4)
    for (const x of [center(s), center(s) - halfWidth, center(s) + 37]) {
      const { ds, dx, y } = surface(s, x)
      expect(height(s, x)).toBe(y)
      expect(ds).toBeCloseTo((height(s + e, x) - height(s - e, x)) / (2 * e), 4)
      expect(dx).toBeCloseTo((height(s, x + e) - height(s, x - e)) / (2 * e), 4)
      expect(surface(s + e, x).ds).toBeCloseTo(surface(s - e, x).ds, 4)
    }
  }
})

it('increases the drop and pitch by class with broad bounded bends and only short up-lips', () => {
  for (const seed of [1, 14, 72]) {
    let previous = 0
    for (const level of SKIER_CLASSES) {
      const { length, slope: pitch, steepest } = CLASSES[level]
      const { center, height } = createTerrain(level, seed)
      const y = (s: number) => height(s, center(s))
      const drop = -y(length)
      const average = Math.atan(drop / length) * 180 / Math.PI
      let peak = 0, turn = 0, climb = 0, high = 0, low = 0
      for (let s = 0; s < length; s++) {
        peak = Math.max(peak, Math.atan(y(s) - y(s + 1)) * 180 / Math.PI)
        turn = Math.max(turn, Math.abs(center(s + 1) - center(s)))
        high = Math.max(high, center(s))
        low = Math.min(low, center(s))
        climb = Math.max(climb, y(s + 5) - y(s))
      }
      expect(turn).toBeLessThan(.45)
      expect(high - low).toBeGreaterThan(40)
      expect(climb).toBeLessThan(.3)
      expect(drop).toBeGreaterThan(previous)
      expect(Math.abs(average - pitch)).toBeLessThan(1.5)
      expect(Math.abs(peak - steepest)).toBeLessThan(3)
      previous = drop
    }
  }
})

it('varies the profile by seed, banks bends inward and flattens beyond the finish', () => {
  const { length } = CLASSES.master
  const { center, height, surface } = createTerrain('master', 7)
  const other = createTerrain('master', 8)
  expect(other.center(130)).not.toBe(center(130))
  expect(other.height(130, 0)).not.toBe(height(130, 0))
  let bends = 0, high = 0, low = 0
  for (let s = 50; s < length - 50; s += 5) {
    const x = center(s)
    const curvature = center(s + 1) - 2 * x + center(s - 1)
    if (Math.abs(curvature) > .004) {
      expect(surface(s, x).dx * curvature).toBeLessThan(0)
      bends++
    }
    const shoulder = height(s, x + 100) - height(s, x)
    low = Math.min(low, shoulder)
    high = Math.max(high, shoulder)
  }
  expect(bends).toBeGreaterThan(50)
  expect(high).toBeGreaterThan(20)
  expect(low).toBeLessThan(-20)
  expect(surface(length + 80, center(length + 80)).ds).toBeCloseTo(0)
})

it('joins moguls, ruts and lips continuously with the gradient of the actual snow', () => {
  const course = generateCourse('master', 12)
  const base = createTerrain('master', 12)
  const e = 1e-5
  for (const kind of ['moguls', 'ruts', 'ramp']) {
    const p = course.features.find(p => p.kind === kind)!
    const lip = p.s + (kind === 'ramp' ? p.length / 4 : 0)
    expect(course.height(lip, p.x) - base.height(lip, p.x)).toBeCloseTo(p.height, 8)
    for (const a of [-.5, -1 / 3, -.21, 0, 1 / 6, .25, .41, .5]) {
      for (const b of [-.5, -.27, -.1, 0, .1, .25, .5]) {
        const s = p.s + p.length * a, x = p.x + p.width * b
        const { dx, ds } = course.surface(s, x)
        expect(ds).toBeCloseTo((course.height(s + e, x) - course.height(s - e, x)) / (2 * e), 4)
        expect(dx).toBeCloseTo((course.height(s, x + e) - course.height(s, x - e)) / (2 * e), 4)
        expect(course.surface(s - e, x).ds).toBeCloseTo(course.surface(s + e, x).ds, 4)
        expect(course.surface(s, x - e).dx).toBeCloseTo(course.surface(s, x + e).dx, 4)
      }
    }
  }
})
