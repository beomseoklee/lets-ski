import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { addRelief } from './terrain'
import { TERRAIN, aiInput, createDriver, generateCourse, getHandling, initialState, MOTION as m, MISS_SPEED, MISS_SLOW, STEP, stepRacer, TIME_LIMIT } from './index'

function plane(pitch: number) {
  const ds = -Math.tan(pitch * Math.PI / 180)
  const height = (s: number) => ds * s
  return { ...generateCourse('beginner', 1), length: 5000, halfWidth: 100, center: () => 0,
    gates: [], obstacles: [], ice: [], height, surface: (s: number) => ({ y: height(s), ds, dx: 0 }) }
}
const course = plane(18)
const h = getHandling(getControlProfile({ speed: 10, turning: 10, balance: 10, stamina: 10, strength: 10 }))
const idle = { steer: 0, tuck: false, brake: false }
const vs = h.maxSpeed * Math.cos(Math.PI / 10)
const moving = { ...initialState(), speed: h.maxSpeed, vs, vy: course.height(vs) }

it('checks intermediate x at every crossing once and interpolates the finish', () => {
  const gates = [{ s: .02, x: 0, width: .05 }, { s: .08, x: 1, width: .2 }]
  const start = { ...moving, vx: 10, speed: Math.hypot(moving.speed, 10) }
  const a = stepRacer(start, idle, h, { ...course, gates })
  expect(a.x).toBeGreaterThan(.1)
  expect(a).toMatchObject({ nextGate: 2, missed: 1, missSlow: MISS_SLOW })
  expect(a.speed).toBeCloseTo(stepRacer(start, idle, h, course).speed * MISS_SPEED)
  const recovering = stepRacer(a, idle, h, { ...course, gates })
  expect(recovering.vs).toBeGreaterThan(a.vs)
  let glide = recovering
  for (let i = 0; i < 60; i++) glide = stepRacer(glide, idle, h, course)
  expect(glide.speed).toBeGreaterThan(a.speed)
  expect(recovering.missSlow).toBeCloseTo(MISS_SLOW - STEP)
  expect(recovering.missed).toBe(1)
  const end = stepRacer(start, idle, h, { ...course, length: a.s / 2 })
  expect(end.finishTime).toBeCloseTo(STEP / 2)
  expect(end.x).toBeCloseTo(a.x / 2)
  expect(stepRacer(end, idle, h, course)).toBe(end)
})

it('pushes a stopped racer clear and restores control before immunity expires', () => {
  const rock = { s: 0, x: 0, radius: 1, kind: 'rock' as const, solid: true as const, hardness: 1, height: 2 }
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
  const slide = { ...moving, vx: 5, speed: Math.hypot(moving.speed, 5) }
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

it('calibrates drag at 18 degrees and responds to steep faces and benches', () => {
  for (const n of [10, 90]) {
    const ability = getHandling(getControlProfile({ speed: n, turning: n, balance: n, stamina: n, strength: n }))
    let state = initialState()
    for (let i = 0; i < 60 * 45; i++) state = stepRacer(state, idle, ability, course)
    // At terminal speed both terms of drag balance the downhill acceleration.
    const force = m.gravity * Math.sin(Math.PI / 10) - m.glide
    const v = state.speed + (force + m.glide) * STEP
    const excess = Math.max(0, v - m.dragOnset - m.dragScale * ability.maxSpeed)
    expect(force * (v / ability.maxSpeed) ** 2 + m.dragGrowth * excess ** 2).toBeCloseTo(force, 3)
    if (n === 10) expect(state.speed / ability.maxSpeed).toBeCloseTo(1, 2)
    else expect(state.speed).toBeLessThan(ability.maxSpeed)
    expect(state.speed).toBeCloseTo(Math.hypot(state.vs, state.vx, state.vy))
    const steep = plane(34), bench = plane(4)
    const before = state.speed
    for (let i = 0; i < 180; i++) state = stepRacer(state, idle, ability, steep)
    expect(state.speed).toBeGreaterThan(before)
    const downhill = state.speed
    if (n === 10) expect(downhill - before).toBeGreaterThan(3)
    else expect(downhill).toBeLessThan(35)
    for (let i = 0; i < 180; i++) state = stepRacer(state, idle, ability, bench)
    expect(state.speed).toBeLessThan(before)
  }
})

it('carves tighter with training, loses speed across the hill and recentres on release', () => {
  const strong = getHandling(getControlProfile({ speed: 10, turning: 90, balance: 90, stamina: 10, strength: 10 }))
  function turn(handling: typeof h) {
    let state = moving
    for (let i = 0; i < 60; i++) state = stepRacer(state, { ...idle, steer: 1 }, handling, course)
    return state
  }
  const basic = turn(h)
  let expert = turn(strong)
  expect(expert.heading).toBeGreaterThan(basic.heading)
  expect(expert.x).toBeGreaterThan(basic.x)
  expect(basic.speed).toBeLessThan(moving.speed - .5)
  for (let i = 0; i < 180; i++) expert = stepRacer(expert, idle, strong, course)
  expect(Math.abs(expert.heading)).toBeLessThan(.01)
})

it('leaves a roll, cannot brake or edge in flight and records normal impact only at touchdown', () => {
  const track = { ...generateCourse('advanced', 28), obstacles: [], gates: [], ice: [] }
  const strong = getHandling(getControlProfile({ speed: 60, turning: 60, balance: 60, stamina: 60, strength: 60 }))
  let state = initialState()
  while (!state.airborne && !state.finishTime && state.elapsed < TIME_LIMIT) state = stepRacer(state, idle, strong, track)
  expect(state.airborne).toBe(true)
  const takeoff = state
  while (state.airborne && state.elapsed < takeoff.elapsed + 2) {
    expect(state.y).toBeGreaterThan(track.height(state.s, state.x))
    expect(state.edge).toBe(0)
    expect(state.vs).toBeLessThanOrEqual(takeoff.vs)
    expect(state.vx / state.vs).toBeCloseTo(takeoff.vx / takeoff.vs, 10)
    const unbraked = stepRacer(state, idle, strong, track)
    state = stepRacer(state, { ...idle, steer: 1, brake: true }, strong, track)
    expect(state.vs).toBe(unbraked.vs)
    expect(state.vx).toBe(unbraked.vx)
  }
  expect(state.airborne).toBe(false)
  expect(state.y).toBeCloseTo(track.height(state.s, state.x))
  expect(state.landingImpact).toBeGreaterThan(0)
  expect(stepRacer(state, idle, strong, track).landingImpact).toBe(0)
})

it.each(SKIER_CLASSES)('can skate away from rest across the whole %s course', level => {
  const track = generateCourse(level, 3)
  for (let s = 0; s < track.length - 5; s += 23) {
    for (const offset of [0, -track.halfWidth - 3, track.halfWidth + 3]) {
      const x = track.center(s) + offset
      let a = { ...initialState(), s, x, y: track.height(s, x) }
      for (let i = 0; i < 120; i++) a = stepRacer(a, idle, h, track)
      expect(a.s).toBeGreaterThan(s + 1)
    }
  }
})

it('redirects more of a skid with better balance at equal speed and turning ability', () => {
  const strong = getHandling(getControlProfile({ speed: 10, turning: 10, balance: 90, stamina: 10, strength: 10 }))
  const slide = { ...moving, vx: 6, speed: Math.hypot(moving.speed, 6) }
  const basic = stepRacer(slide, idle, h, course)
  const expert = stepRacer(slide, idle, strong, course)
  expect(expert.vx).toBeLessThan(basic.vx)
  expect(expert.speed).toBeGreaterThan(basic.speed)
  expect(expert.speed).toBeLessThan(slide.speed)
})

it('brushes foliage, clips trunks and reports impact only on the contact tick', () => {
  const tree = { kind: 'tree', s: .7, x: 0, height: 6, radius: .3, solid: true, hardness: .9 } as const
  const track = { ...course, obstacles: [tree] }
  const miss = stepRacer({ ...moving, x: .7 }, idle, h, track)
  expect(miss.impact).toBeNull()
  const hit = stepRacer(moving, idle, h, track)
  expect(hit.impact?.obstacle).toBe(tree)
  expect(hit.impact?.angle).toBeCloseTo(0)
  expect(hit.impact?.speed).toBeCloseTo(moving.speed, 1)
  expect(stepRacer(hit, idle, h, track).impact).toBeNull()
  const glancing = stepRacer({ ...moving, x: .4 }, idle, h, track)
  expect(glancing.impact?.angle).toBeCloseTo(Math.asin(.4 / (tree.radius + m.skierRadius)))
})

it('sweeps along an angled log including the round ends and clears low wood in flight', () => {
  const log = { kind: 'log', s: 1.75, x: 0, height: .6, radius: .3, solid: true, hardness: .7,
    axis: { s: 1, x: 2 } } as const
  const track = { ...course, obstacles: [log] }
  const end = stepRacer({ ...moving, x: -2 }, idle, h, track)
  expect(end.impact?.obstacle).toBe(log)
  expect(stepRacer({ ...moving, x: 2 }, idle, h, track).impact).toBeNull()
  expect(stepRacer({ ...moving, x: -2.7 }, idle, h, track).impact).toBeNull()
  const middle = stepRacer({ ...moving, s: 1 }, idle, h, track)
  expect(middle.impact?.angle).toBeCloseTo(Math.atan(.5))
  const stump = { ...log, kind: 'stump' as const, s: .7, axis: undefined }
  for (const obstacle of [log, stump]) {
    const jump = { ...moving, x: obstacle === log ? -2 : 0, airborne: true }
    const courseWithWood = { ...plane(0), obstacles: [obstacle] }
    expect(stepRacer({ ...jump, y: .8 }, idle, h, courseWithWood).impact).toBeNull()
    expect(stepRacer({ ...jump, y: .4 }, idle, h, courseWithWood).impact?.obstacle).toBe(obstacle)
  }
})

it.each(['ramp', 'moguls'])('launches from %s and lands in the reserved distance', kind => {
  const feature = generateCourse('master', 12).features.find(p => p.kind === kind)!
  const p = { ...feature, x: 0, s: 20 }
  const track = { ...course, ...addRelief(course, [p]), features: [p] }
  const strong = getHandling(getControlProfile({ speed: 90, turning: 90, balance: 90, stamina: 90, strength: 90 }))
  const speed = 30, vs = speed * Math.cos(Math.PI / 10)
  let state = { ...initialState(), speed, vs, vy: course.height(vs) }
  while (!state.airborne && state.s < p.s + p.length / 2) state = stepRacer(state, idle, strong, track)
  expect(state.airborne).toBe(true)
  expect(state.s).toBeGreaterThan(p.s - p.length / 2)
  while (state.airborne && state.elapsed < 4) state = stepRacer(state, idle, strong, track)
  expect(state.landingImpact).toBeGreaterThan(0)
  expect(state.s).toBeLessThan(p.s + p.length / 2 + TERRAIN.landing)
  expect(state.impact).toBeNull()
})
