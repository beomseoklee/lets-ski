import { expect, it } from 'vitest'
import { getControlProfile } from '../skier'
import { generateCourse, getHandling, initialState, MISS_PENALTY, STEP, stepRacer } from './index'

const course = { ...generateCourse('beginner', 1), center: () => 0, gates: [], obstacles: [], ice: [] }
const h = getHandling(getControlProfile({ speed: 10, turning: 10, balance: 10, stamina: 10 }))
const idle = { steer: 0, tuck: false, brake: false }
const moving = { ...initialState(), speed: h.maxSpeed }

it('checks intermediate x at every crossing once and interpolates the finish', () => {
  const gates = [{ s: .02, x: 0, width: .05 }, { s: .08, x: 1, width: .2 }]
  const start = { ...moving, vx: 10 }
  const a = stepRacer(start, idle, h, { ...course, gates })
  expect(a.x).toBeGreaterThan(.1)
  expect(a).toMatchObject({ nextGate: 2, missed: 1, penalty: MISS_PENALTY })
  expect(stepRacer(a, idle, h, { ...course, gates }).penalty).toBe(MISS_PENALTY)
  const end = stepRacer(start, idle, h, { ...course, length: a.s / 2 })
  expect(end.finishTime).toBeCloseTo(STEP / 2)
  expect(end.x).toBeCloseTo(a.x / 2)
  expect(stepRacer(end, idle, h, course)).toBe(end)
})

it('pushes a stopped racer clear and restores control before immunity expires', () => {
  const rock = { s: 0, x: 0, radius: 1, kind: 'rock' as const }
  const track = { ...course, obstacles: [rock] }
  const hit = stepRacer(moving, idle, h, track)
  expect(hit.speed).toBeLessThan(moving.speed / 2)
  expect(Math.abs(hit.x)).toBeGreaterThan(rock.radius)
  const turn = { ...idle, steer: 1 }
  expect(stepRacer(hit, turn, h, track).edge).toBe(0)
  let a = stepRacer(initialState(), idle, h, track)
  for (let i = 0; i < 120 && a.stumble > 0; i++) a = stepRacer(a, idle, h, track)
  expect(a.immunity).toBeGreaterThan(0)
  expect(stepRacer(a, turn, h, track).edge).toBeGreaterThan(0)
  for (let i = 0; i < 300; i++) a = stepRacer(a, idle, h, track)
  expect(a.s).toBeGreaterThan(20)
  expect(a.immunity).toBe(0)
})

it('trades stamina and steering for tuck speed and slows on braking or exhaustion', () => {
  const turn = { ...idle, steer: 1 }
  const normal = stepRacer(moving, turn, h, course)
  const tuck = stepRacer(moving, { ...turn, tuck: true }, h, course)
  expect(tuck.speed).toBeGreaterThan(normal.speed)
  expect(tuck.vx).toBeLessThan(normal.vx)
  expect(tuck.stamina).toBeLessThan(normal.stamina)
  expect(stepRacer({ ...moving, stamina: 0 }, turn, h, course).speed).toBeLessThan(normal.speed)
  expect(stepRacer(moving, { ...idle, brake: true }, h, course).speed).toBeLessThan(normal.speed)
})

it('slides farther on ice and returns from deep snow', () => {
  const slide = { ...moving, vx: 5 }
  const ice = [{ s: 0, x: 0, length: 20, width: 10 }]
  expect(stepRacer(slide, idle, h, { ...course, ice }).vx).toBeGreaterThan(stepRacer(slide, idle, h, course).vx)
  let a = { ...moving, x: course.halfWidth + 10 }
  for (let i = 0; i < 60; i++) a = stepRacer(a, idle, h, course)
  expect(a.speed).toBeLessThan(moving.speed * .7)
  expect(a.x).toBeLessThan(course.halfWidth)
})
