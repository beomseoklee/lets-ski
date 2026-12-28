import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { aiInput, createDriver, generateCourse, getHandling, initialState, MISS_SPEED, MISS_SLOW, STEP, stepRacer, TIME_LIMIT } from './index'

const course = { ...generateCourse('beginner', 1), center: () => 0, gates: [], obstacles: [], ice: [] }
const h = getHandling(getControlProfile({ speed: 10, turning: 10, balance: 10, stamina: 10, strength: 10 }))
const idle = { steer: 0, tuck: false, brake: false }
const moving = { ...initialState(), speed: h.maxSpeed }

it('checks intermediate x at every crossing once and interpolates the finish', () => {
  const gates = [{ s: .02, x: 0, width: .05 }, { s: .08, x: 1, width: .2 }]
  const start = { ...moving, vx: 10 }
  const a = stepRacer(start, idle, h, { ...course, gates })
  expect(a.x).toBeGreaterThan(.1)
  expect(a).toMatchObject({ nextGate: 2, missed: 1, missSlow: MISS_SLOW })
  expect(a.speed).toBeCloseTo(start.speed * MISS_SPEED)
  const recovering = stepRacer(a, idle, h, { ...course, gates })
  expect(recovering.speed).toBeGreaterThan(a.speed)
  expect(recovering.missSlow).toBeCloseTo(MISS_SLOW - STEP)
  expect(recovering.missed).toBe(1)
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

it.each(SKIER_CLASSES)('finishes sooner by taking gates than skiing straight on %s', level => {
  // Isolate gate choice from any accidental collisions or trips into deep snow.
  const track = { ...generateCourse(level, 19), obstacles: [], ice: [], halfWidth: 30 }
  const driver = createDriver('master', track, 1)
  const ability = getHandling(getControlProfile({ speed: 60, balance: 60, turning: 60, stamina: 60, strength: 60 }))
  function run(straight: boolean) {
    let state = initialState()
    while (state.finishTime === null && state.elapsed < TIME_LIMIT) {
      const steer = straight ? 0 : aiInput(state, ability, track, driver).steer
      state = stepRacer(state, { ...idle, steer }, ability, track)
    }
    expect(state.finishTime).not.toBeNull()
    return state
  }
  const clean = run(false)
  const straight = run(true)
  expect(clean.missed).toBe(0)
  expect(straight.missed).toBeGreaterThan(0)
  expect(straight.finishTime).toBeGreaterThan(clean.finishTime!)
})
