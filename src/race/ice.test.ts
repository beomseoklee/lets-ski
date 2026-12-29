import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { createIce, createRng, generateCourse, getHandling, iciness, initialState, MOTION, stepRacer } from './index'
import type { IcePatch } from './types'

const field = { s: 200, x: 3, width: 9, length: 18 }
const idle = { steer: 0, tuck: false, brake: false }

function sample(ice: IcePatch[], visit: (s: number, x: number, icy: number) => void, step = .25) {
  for (let s = field.s - 30; s < field.s + 30; s += step)
    for (let x = field.x - 30; x < field.x + 30; x += step) visit(s, x, iciness(ice, s, x))
}

it('covers as much snow as the old field, keeps its clean side and never repeats a shape', () => {
  const outlines = new Set<string>(), counts = new Set<number>()
  let total = 0
  const seeds = 60
  for (let seed = 0; seed < seeds; seed++) {
    const side = seed % 2 ? 1 : -1
    const ice = createIce(createRng(seed), field, side)
    let area = 0, near = Infinity, low = Infinity, high = -Infinity
    sample(ice, (s, x, icy) => {
      if (icy < 0 || icy > 1) throw new Error('Iciness out of range')
      area += icy / 16
      if (icy < .5) return
      near = Math.min(near, side * (x - field.x))
      low = Math.min(low, s)
      high = Math.max(high, s)
    })
    total += area
    expect(near).toBeGreaterThan(-field.width / 2 - .3)
    expect(near).toBeLessThan(-field.width / 2 + .6)
    expect(high - low).toBeLessThan(field.length * 1.5)
    outlines.add(ice[0]!.waves.map(w => w.size.toFixed(3)).join())
    counts.add(ice.length)
  }
  expect(total / seeds / (field.width * field.length)).toBeGreaterThan(.94)
  expect(total / seeds / (field.width * field.length)).toBeLessThan(1.04)
  expect(outlines.size).toBe(seeds)
  expect(counts).toEqual(new Set([1, 2, 3, 4]))
})

it('bends and eases its edge instead of drawing a box', () => {
  for (let seed = 0; seed < 20; seed++) {
    const ice = createIce(createRng(seed), field, 1)
    const p = ice[0]!
    // The corners of the bounding box stay plain snow.
    for (const a of [-.49, .49]) for (const b of [-.49, .49])
      expect(iciness([p], p.s + a * p.length, p.x + b * p.width)).toBe(0)
    expect(iciness([p], p.s, p.x)).toBe(1)
    let previous = 1, soft = 0
    for (let x = p.x; x < p.x + p.width; x += .05) {
      const icy = iciness([p], p.s, x)
      expect(Math.abs(icy - previous)).toBeLessThan(.12)
      if (icy > 0 && icy < 1) soft += .05
      previous = icy
    }
    expect(previous).toBe(0)
    expect(soft).toBeGreaterThan(.5)
  }
})

it.each(SKIER_CLASSES)('slips inside the drawn shape and grips outside it on %s', level => {
  const handling = getHandling(getControlProfile({ speed: 50, turning: 50, balance: 50, stamina: 50, strength: 50 }))
  let checked = 0
  for (let seed = 0; seed < 12; seed++) {
    const course = generateCourse(level, seed)
    expect(generateCourse(level, seed).ice).toEqual(course.ice)
    const slip = (s: number, x: number, ice: IcePatch[]) =>
      stepRacer({ ...initialState(), s, x, y: course.height(s, x), vs: 15, vx: 5, speed: 16, elapsed: 20 }, idle, handling, { ...course, obstacles: [], ice })
    for (const p of course.ice) {
      for (const [a, b] of [[0, 0], [.2, .1], [.49, .49], [-.6, 0], [0, .7]] as const) {
        const s = p.s + a * p.length, x = p.x + b * p.width
        const icy = iciness(course.ice, s, x), dry = slip(s, x, [])
        const wet = slip(s, x, course.ice)
        if (!icy) expect(wet).toEqual(dry)
        // The grip force shrinks, so less of the sideways slide is lost.
        else expect(wet.vx).not.toBe(dry.vx)
        if (icy === 1 && !dry.airborne) expect(wet.vx).toBeGreaterThan(dry.vx)
        checked++
      }
    }
  }
  expect(checked).toBeGreaterThan(30)
  expect(MOTION.iceGrip).toBeLessThan(.5)
})
