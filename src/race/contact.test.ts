import { expect, it } from 'vitest'
import { impactRoll, resolveContact } from './contact'

const a = { s: 0, x: 0, vs: 14, vx: 2, balance: .1, strength: .2 }
const b = { ...a, x: .8, strength: .9, vx: 0 }
const roll = { a: .3, b: .7 }

it('exchanges momentum along the normal with exact symmetry and independent seeded rolls', () => {
  const sample = (seed = 1, tick = 360, id = 3, other = 5) => impactRoll(seed, tick, id, other)
  const samples = [sample(), sample(2), sample(1, 361), sample(1, 360, 5, 3), sample(1, 360, 3, 4)]
  expect(new Set(samples).size).toBe(samples.length)
  expect(samples.every(n => n >= 0 && n < 1)).toBe(true)
  expect(sample()).toBe(samples[0])
  for (const other of [b, { ...b, s: .3, vs: 13 }, { ...b, x: 0 }]) {
    const hit = resolveContact(a, other, roll)
    expect(resolveContact(a, other, roll)).toEqual(hit)
    expect(resolveContact(other, a, { a: roll.b, b: roll.a })).toEqual({ closing: hit.closing, a: hit.b, b: hit.a })
    for (const axis of ['vs', 'vx'] as const)
      expect(hit.a[axis] * (1 + a.strength) + hit.b[axis] * (1 + b.strength)).toBeCloseTo(0, 12)
    expect(hit.a.impact).toBeGreaterThan(hit.b.impact)
  }
})

it('distinguishes a brush, a nudge, a rear impact and skiers moving apart', () => {
  const passing = { ...a, vs: 27, vx: .2 }
  const brush = resolveContact(passing, b, { a: 0, b: 0 })
  expect(brush.closing).toBe(.2)
  expect(brush.a.outcome).toBe('none')
  expect(brush.b.outcome).toBe('none')
  const nudge = resolveContact({ ...a, vx: 1.5 }, { ...b, strength: a.strength }, roll)
  expect(nudge.a.chance).toBeLessThan(.25)
  expect(nudge.a.outcome).toBe('wobble')
  expect(nudge.b.outcome).toBe('wobble')
  const rear = resolveContact(passing, { ...b, x: 0, s: .8 }, roll)
  expect(rear.closing).toBe(13)
  expect(rear.a.chance).toBeCloseTo(.898)
  expect(rear.a.outcome).toBe('fall')
  expect(resolveContact({ ...a, vx: -2 }, b, roll).a).toMatchObject({ vx: 0, vs: 0, outcome: 'none' })
})

it('reduces fall risk linearly with balance for the same crossing hit', () => {
  const hit = (balance: number) => resolveContact({ ...a, balance }, b, roll).a
  const low = hit(.1), mid = hit(.6), high = hit(.9)
  expect(mid.impact).toBe(low.impact)
  expect(high.impact).toBe(low.impact)
  expect(low.chance - mid.chance).toBeGreaterThan(.25)
  expect(mid.chance - high.chance).toBeGreaterThan(.15)
  expect((low.chance - mid.chance) / .5).toBeCloseTo((mid.chance - high.chance) / .3)
})

it('increases risk smoothly with received impulse and reduces it with balance and strength', () => {
  let previous = 0
  for (let i = 0; i <= 100; i++) {
    const n = i / 100
    const hit = resolveContact({ ...a, vx: n * 3 }, b, roll).a
    expect(hit.chance).toBeGreaterThanOrEqual(previous)
    expect(hit.chance - previous).toBeLessThan(.04)
    previous = hit.chance
    if (!i) continue
    for (const key of ['strength', 'balance']) {
      const test = (v: number) => resolveContact({ ...a, vx: 1.2, [key]: v }, b, roll).a
      expect(test(n).chance).toBeLessThan(test(n - .01).chance)
      if (key === 'strength') expect(test(n).impact).toBeLessThan(test(n - .01).impact)
    }
  }
  const expert = resolveContact({ ...a, balance: 1, vx: 15 }, b, { a: .5, b: .5 })
  expect(expert.a.outcome).toBe('wobble')
  expect(expert.b.outcome).toBe('fall')
})
