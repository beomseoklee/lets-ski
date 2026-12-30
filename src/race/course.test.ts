import { courseConfig, SLOPE_CONFIG, SLOPES, type Slope } from './slopes'
import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES, type SkierClass } from '../skier'
import { CLASSES, MOTION, TERRAIN as t } from './config'
import { generateCourse, racingLine, startLanes } from './course'
import { getHandling, turnRate } from './handling'
import type { Course, Obstacle } from './types'

const courses = SKIER_CLASSES.flatMap(level => SLOPES.map(track => ({ level, track })))

it('narrows the opening by at least 14% at every promotion', () => {
  let previous = Infinity
  expect(CLASSES.beginner.gateWidth).toBeGreaterThanOrEqual(8.5)
  for (const level of SKIER_CLASSES) {
    const width = CLASSES[level].gateWidth
    expect(width).toBeGreaterThan(0)
    expect(width).toBeLessThanOrEqual(previous * .86)
    previous = width
  }
})

it.each(SLOPES)('narrows the gates with every class on %s', track => {
  // Widths before the slopes were added. No slope may be easier than that.
  const limits = { beginner: 9, intermediate: 7.6, advanced: 6.3, expert: 5.2, master: 4.3, olympic: 4.3 }
  let previous = Infinity
  for (const level of SKIER_CLASSES) {
    const { gates } = generateCourse(level, 7, track)
    for (const g of gates) expect(g.width).toBeLessThanOrEqual(limits[level])
    expect(gates[0]!.width).toBeLessThan(previous)
    previous = gates[0]!.width
  }
})

// Mean change of heading per metre along the course centre.
function curviness(level: SkierClass, track: Slope) {
  let sum = 0, count = 0
  for (let seed = 0; seed < 20; seed++) {
    const { center, length } = generateCourse(level, seed, track)
    for (let s = 60; s < length - 60; s += 2) {
      sum += Math.abs(center(s + 2) - 2 * center(s) + center(s - 2)) / 4
      count++
    }
  }
  return sum / count
}

it('never eases the bends in a higher class, and matches the ratings', () => {
  const last = new Map<Slope, number>()
  for (const level of SKIER_CLASSES) {
    const bends = SLOPES.map(track => curviness(level, track))
    const least = Math.min(...bends), most = Math.max(...bends)
    console.log(level, SLOPES.map((track, i) => track + ' ' + (1000 * bends[i]!).toFixed(2)).join(', '))
    SLOPES.forEach((track, i) => {
      const value = bends[i]!, previous = last.get(track) ?? 0
      expect(value, level + ' ' + track).toBeGreaterThan(previous * (level === 'olympic' ? 1.05 : 1))
      // One dot for the gentlest slope of the class, five for the curviest.
      expect(Math.abs(1 + 4 * (value - least) / (most - least) - SLOPE_CONFIG[track].bends)).toBeLessThan(.75)
      last.set(track, value)
    })
    expect(bends[SLOPES.indexOf('forest')]).toBe(most)
  }
})

it.each(courses)('misses most gates following the centre of $level $track without turning', ({ level, track }) => {
  const { center, gates } = generateCourse(level, 7, track)
  const missed = gates.filter(g => Math.abs(g.x - center(g.s)) > g.width / 2)
  expect(missed.length).toBeGreaterThan(gates.length / 2)
})

it('repeats the same layout and bends for a seed', () => {
  const { center, surface, height, elevation, ...layout } = generateCourse('advanced', 0)
  const { center: again, surface: surface2, height: height2, elevation: elevation2, ...repeat } = generateCourse('advanced', 0)
  expect(surface(252, 0)).toEqual(surface2(252, 0))
  expect(elevation(90)).toBe(elevation2(90))
  expect(height(90, 5)).toBe(height2(90, 5))
  expect(repeat).toEqual(layout)
  expect(again(423)).toBe(center(423))
  expect(center(0)).toBe(0)
  expect(generateCourse('advanced', 1).obstacles).not.toEqual(layout.obstacles)
})

function distance(o: Obstacle, s: number, x: number) {
  const a = o.axis
  const u = a ? Math.max(-1, Math.min(1, ((s - o.s) * a.s + (x - o.x) * a.x) / (a.s ** 2 + a.x ** 2))) : 0
  return Math.hypot(s - o.s - u * (a?.s ?? 0), x - o.x - u * (a?.x ?? 0)) - o.radius
}

function visible(course: Course, o: Pick<Obstacle, 's' | 'x' | 'height'>, span: number, lane = 0) {
  const x = racingLine(course, o.s - span, lane)
  const eye = course.height(o.s - span, x) + t.sightHeight
  const target = course.height(o.s, o.x) + o.height / 2
  for (let i = .5; i < span; i += .5) {
    const ground = course.height(o.s - i, o.x + (x - o.x) * i / span)
    if (ground >= target + (eye - target) * i / span) return false
  }
  return true
}

it.each(courses)('keeps a turnable, visible corridor from all eight lanes on $level $track', ({ level, track }) => {
  const c = courseConfig(level, track)
  const n = c.ability[0]
  const h = getHandling(getControlProfile({ speed: n, turning: n, balance: n, stamina: n, strength: n }))
  let near = 0, peakTurn = 0
  for (let seed = 0; seed < 25; seed++) {
    const course = generateCourse(level, seed, track)
    const { gates, obstacles, center, length, features } = course
    const piste = obstacles.filter(o => Math.abs(o.x - center(o.s)) <= c.halfWidth)
    expect([gates.length, piste.length, features.length], 'seed ' + seed)
      .toEqual([c.gateCount, Math.round(c.length * c.density / 100), c.features])
    expect(obstacles.length).toBeGreaterThan(piste.length)
    expect(obstacles.every((o, i) => !i || o.s >= obstacles[i - 1]!.s)).toBe(true)
    const side = Math.sign(gates[0]!.x - center(gates[0]!.s))
    const span = c.reaction * c.speed
    expect(gates.every((g, i) => {
      const offset = g.x - center(g.s)
      return Math.abs(racingLine(course, g.s) - g.x) < 1e-6 && offset * side * (-1) ** i > 0 &&
        Math.abs(offset) + g.width / 2 < c.halfWidth && g.width === c.gateWidth &&
        g.s - (gates[i - 1]?.s ?? 0) >= span &&
        features.every(p => p.kind === 'narrow' || Math.abs(g.s - p.s) - p.length / 2 >= c.speed * t.gateRun - 1e-6)
    })).toBe(true)
    for (const g of gates) {
      const approach = piste.filter(o => o.s >= g.s - span && o.s <= g.s)
      for (const lane of g === gates[0] ? startLanes : [0]) {
        const eye = racingLine(course, g.s - span, lane)
        for (const side of [-1, 1]) {
          const x = g.x + side * g.width / 2
          if (!visible(course, { s: g.s, x, height: 3 }, span, lane)) throw Error('Hidden gate on seed ' + seed)
          for (const o of approach) {
            const ray = x + (eye - x) * (g.s - o.s) / span
            const radius = o.kind === 'tree' ? o.radius * t.crown : o.radius + (o.axis?.x ?? 0)
            if (Math.abs(ray - o.x) <= radius) throw Error('Obscured pole on seed ' + seed)
          }
        }
      }
    }
    const ends = (s: number, r: number) => s - r >= t.start && s + r <= length - t.clear
    expect(features.every(p => ends(p.s, p.length / 2))).toBe(true)
    const drops = features.filter(p => p.kind === 'drop')
    expect(obstacles.every(o => {
      const r = o.radius + Math.abs(o.axis?.s ?? 0)
      return o.solid && o.height > 0 && o.hardness > 0 && ends(o.s, r)
        && drops.every(p => o.s + r < p.s - p.length / 2 - t.approach || o.s - r > p.s + p.length / 2 + t.landing)
        && gates.every(g => Math.abs(o.s - g.s) > r + MOTION.skierRadius ||
          Math.abs(o.x - g.x) > g.width / 2 + o.radius + (o.axis?.x ?? 0) + MOTION.skierRadius)
    })).toBe(true)
    expect(piste.every(o => visible(course, o, span) && visible(course, o, span / 2)
      && (o.s - span >= gates[0]!.s || startLanes.every(x => visible(course, o, span, x)))), 'sight at seed ' + seed).toBe(true)
    for (const p of features.filter(p => p.kind === 'narrow')) {
      const pair = piste.filter(o => o.s === p.s)
      expect(pair.map(o => Math.sign(o.x - p.x))).toEqual([-1, 1])
      expect(pair.every(o => Math.abs(o.x - p.x) - o.radius > p.width / 2 + MOTION.skierRadius)).toBe(true)
    }
    for (const lane of startLanes) {
      expect(racingLine(course, 0, lane)).toBe(lane)
      const end = lane === startLanes[0] ? length : gates[0]!.s
      let last = racingLine(course, 0, lane), angle = 0
      for (let s = 1; s <= end; s++) {
        const x = racingLine(course, s, lane)
        const heading = Math.atan(x - last)
        if (s > 1) peakTurn = Math.max(peakTurn, c.speed * Math.abs(heading - angle))
        last = x
        angle = heading
      }
    }
    const margin = c.clearance + MOTION.skierRadius
    for (const o of piste) {
      let gap = Infinity
      for (let s = o.s - 6; s <= o.s + 6; s += .5) {
        const lanes = s < gates[0]!.s ? startLanes : [0]
        for (const lane of lanes) gap = Math.min(gap, distance(o, s, racingLine(course, s, lane)))
      }
      if (gap < margin + 1) near++
      if (gap < margin) throw Error('Blocked line on seed ' + seed)
    }
  }
  expect(near).toBeGreaterThan(25)
  expect(peakTurn).toBeLessThan(turnRate(h, c.speed))
})

it.each(SLOPES)('increases obstacle and feature density with class on %s', track => {
  let density = 0, features = 0
  for (const level of SKIER_CLASSES) {
    const course = generateCourse(level, 7, track)
    const piste = course.obstacles.filter(o => Math.abs(o.x - course.center(o.s)) < course.halfWidth)
    expect(piste.length / course.length).toBeGreaterThan(density)
    expect(course.features.length).toBeGreaterThan(features)
    density = piste.length / course.length
    features = course.features.length
  }
})
