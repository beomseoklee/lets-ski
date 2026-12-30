import { courseConfig, SLOPES } from './slopes'
import { expect, it } from 'vitest'
import { SKIER_CLASSES } from '../skier'
import { generateCourse, racingLine } from './course'
import { CLASSES, MOUNTAIN, TERRAIN } from './config'
import { createTerrain } from './terrain'

const courses = SKIER_CLASSES.flatMap(level => SLOPES.map(track => ({ level, track })))

it.each(courses)('starts level across lanes and has smooth metre samples on $level $track', ({ level, track }) => {
  const { surface, height, center } = createTerrain(level, 13, track)
  const { length, halfWidth } = courseConfig(level, track)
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

const angle = (grade: number) => Math.atan(grade) * 180 / Math.PI

it.each(courses)('descends on the whole $level $track surface, through turns and over every feature', ({ level, track }) => {
  const { length, halfWidth, slope, steepest, bend } = courseConfig(level, track)
  let low = Infinity, high = 0, base = Infinity, easing = 0, across = 0, line = Infinity
  for (let seed = 0; seed < 25; seed++) {
    const course = generateCourse(level, seed, track)
    const { center, height, surface, gates } = course
    const spacing = gates[0]!.s
    const hill = createTerrain(level, seed, track)
    function row(s: number, from: number, to: number, step: number) {
      const mid = center(s)
      const turn = (center(s + .001) - center(s - .001)) / .002
      const norm = Math.sqrt(1 + turn * turn)
      const ahead = center(s + 60)
      for (let x = from; x <= to + 1e-6; x += step) {
        const { y, ds, dx } = surface(s, x)
        const along = -(ds + dx * turn)
        const grade = Math.min(-ds, along / norm)
        low = Math.min(low, grade)
        high = Math.max(high, -ds, along / norm)
        if (Math.abs(x - mid) <= halfWidth + 1e-6) {
          const snow = hill.surface(s, x)
          base = Math.min(base, -snow.ds, -(snow.ds + snow.dx * turn) / norm)
        }
        const average = (y - height(s + 60, x + ahead - mid)) / 60
        easing = Math.max(easing, angle(along) - angle(average))
        if (Math.abs(x - ahead) <= halfWidth)
          across = Math.max(across, angle(-ds) - angle((y - height(s + 60, x)) / 60))
      }
    }
    function checkLines(s: number) {
      const i = Math.min(gates.length, Math.floor(s / spacing))
      const a = gates[i - 1] ?? { s: 0, x: 0 }
      const b = gates[i] ?? { s: length, x: center(length) }
      const chord = (b.x - a.x) / spacing
      const direct = surface(s, a.x + chord * (s - a.s))
      const carved = surface(s, racingLine(course, s))
      const heading = (racingLine(course, s + .001) - racingLine(course, s - .001)) / .002
      line = Math.min(line, -direct.ds - direct.dx * chord, -carved.ds - carved.dx * heading)
    }
    let peak = 0, turn = 0, left = 0, right = 0
    for (let s = 0; s <= length; s++) {
      const x = center(s)
      left = Math.min(left, x)
      right = Math.max(right, x)
      turn = Math.max(turn, Math.abs(center(s + 1) - x))
      row(s, x - halfWidth, x + halfWidth, halfWidth / 6)
      checkLines(s)
      peak = Math.max(peak, hill.height(s, x) - hill.height(s + 1, center(s + 1)))
    }
    for (const p of course.features) {
      for (let s = p.s - p.length / 2; s <= p.s + p.length / 2; s += .25) {
        row(s, p.x - p.width / 2, p.x + p.width / 2, .25)
        checkLines(s)
      }
    }
    for (let s = length; s <= length + MOUNTAIN.beyond; s++) {
      for (const offset of [-halfWidth, 0, halfWidth])
        if (surface(s, center(s) + offset).ds > -.05) throw Error('Level run-out at ' + s)
    }
    expect(angle(-height(length, center(length)) / length)).toBeCloseTo(slope, 2)
    expect(turn).toBeLessThan(level === 'olympic' ? .54 : .485)
    expect(right - left).toBeGreaterThan(1.95 * bend)
    expect(angle(peak)).toBeCloseTo(steepest, 1)
  }
  console.log(level, { low: angle(low), high: angle(high), base: angle(base), easing, across, line: angle(line) })
  expect(angle(base)).toBeGreaterThanOrEqual(slope * .75)
  expect(angle(low)).toBeGreaterThanOrEqual(slope * .55)
  expect(angle(high)).toBeGreaterThanOrEqual(steepest - .05)
  expect(angle(high)).toBeLessThan(steepest + (level === 'olympic' ? 2.6 : 2))
  expect(line).toBeGreaterThan(0)
  expect(Math.max(across, easing)).toBeLessThanOrEqual(slope <= 20 ? 5 : 7)
})

it('varies the profile by seed, banks bends inward and raises both walls above the piste', () => {
  const { length } = CLASSES.master
  const { center, height, surface } = createTerrain('master', 7)
  const other = createTerrain('master', 8)
  expect(other.center(130)).not.toBe(center(130))
  expect(other.height(130, 0)).not.toBe(height(130, 0))
  let bends = 0
  for (let s = 50; s < length - 50; s += 5) {
    const x = center(s)
    const curvature = center(s + 1) - 2 * x + center(s - 1)
    if (Math.abs(curvature) > .002) {
      expect(surface(s, x).dx * curvature).toBeLessThan(0)
      bends++
    }
    for (const side of [-1, 1]) {
      const wall = x + side * MOUNTAIN.width
      const { y, dx } = surface(s, wall)
      expect(y - height(s, x)).toBeGreaterThan(12)
      expect(angle(side * dx)).toBeGreaterThan(10)
      expect(angle(side * dx)).toBeLessThan(25)
      expect(height(s + 1, center(s + 1) + side * MOUNTAIN.width)).toBeLessThan(y)
    }
  }
  expect(bends).toBeGreaterThan(50)
  expect(surface(length + 200, center(length + 200)).ds).toBeLessThan(-.1)
})

it('joins moguls, ruts and lips continuously with the gradient of the actual snow', () => {
  const course = generateCourse('master', 12)
  const base = createTerrain('master', 12)
  const e = 1e-5
  for (const kind of ['moguls', 'ruts', 'drop']) {
    const p = course.features.find(p => p.kind === kind)!
    const extreme = p.s + (kind === 'drop' ? TERRAIN.dropFace - p.length / 2 : 0)
    expect(course.height(extreme, p.x) - base.height(extreme, p.x)).toBeCloseTo(p.height, 8)
    const samples = [-.5, -1 / 3, -.21, 0, 1 / 6, .25, .41, .5]
    if (kind === 'drop') {
      expect(p.height).toBeLessThan(0)
      const lip = p.s - p.length / 2
      expect(course.surface(lip, p.x)).toEqual(base.surface(lip, p.x))
      for (const d of [TERRAIN.roundLip, TERRAIN.dropFace - TERRAIN.roundLip, TERRAIN.dropFace])
        samples.push(d / p.length - .5)
    }
    for (const a of samples) {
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
