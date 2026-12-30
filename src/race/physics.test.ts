import { expect, it } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { addRelief } from './terrain'
import { CLASSES, CONTACT, fall, findImpact, TERRAIN, aiInput, createDriver, createIce, createRng, generateCourse, getHandling, initialState, MOTION as m, MISS_PENALTY, START_PUSH, STEP, stepRacer, TIME_LIMIT } from './index'

function plane(pitch: number, level: typeof SKIER_CLASSES[number] = 'beginner') {
  const ds = -Math.tan(pitch * Math.PI / 180)
  const height = (s: number) => ds * s
  return { ...generateCourse(level, 1), length: 5000, halfWidth: 100, center: () => 0,
    gates: [], obstacles: [], ice: [], height, surface: (s: number) => ({ y: height(s), ds, dx: 0 }) }
}
const course = plane(18)
const h = getHandling(getControlProfile({ speed: 10, turning: 10, balance: 10, stamina: 10, strength: 10 }))
const idle = { steer: 0, tuck: false, brake: false }
const vs = h.maxSpeed * Math.cos(Math.PI / 10)
const moving = { ...initialState(), elapsed: START_PUSH.duration, speed: h.maxSpeed, vs, vy: course.height(vs) }

it.each(SKIER_CLASSES)('judges the skier centre up to both inner pole faces on %s', level => {
  const gate = { s: .1, x: 31, width: CLASSES[level].gateWidth }
  const track = { ...course, gates: [gate] }
  for (const side of [-1, 1]) {
    const edge = gate.x + side * gate.width / 2
    for (const offset of [-.01, 0, .01]) {
      const next = stepRacer({ ...moving, x: edge + side * offset }, idle, h, track)
      expect(next.nextGate).toBe(1)
      expect(next.missed).toBe(offset > 0 ? 1 : 0)
    }
  }
})

it('checks intermediate x at every crossing once and interpolates the finish', () => {
  const gates = [{ s: .02, x: 0, width: .05 }, { s: .08, x: 1, width: .2 }]
  const start = { ...moving, vx: 10, speed: Math.hypot(moving.speed, 10) }
  const a = stepRacer(start, idle, h, { ...course, gates })
  expect(a.x).toBeGreaterThan(.1)
  expect(a).toMatchObject({ nextGate: 2, missed: 1 })
  // A miss counts without disturbing the skier in any way.
  expect({ ...a, nextGate: 0, missed: 0 }).toEqual(stepRacer(start, idle, h, course))
  const recovering = stepRacer(a, idle, h, { ...course, gates })
  expect(recovering.missed).toBe(1)
  const end = stepRacer(start, idle, h, { ...course, length: a.s / 2 })
  expect(end.finishTime).toBeCloseTo(start.elapsed + STEP / 2)
  expect(end.x).toBeCloseTo(a.x / 2)
  expect(stepRacer(end, idle, h, course)).toBe(end)
})

it('pushes a stopped racer clear and restores control after a light stumble', () => {
  const rock = { s: 0, x: 0, radius: 1, kind: 'rock' as const, solid: true as const, hardness: 1, height: 2 }
  const track = { ...course, obstacles: [rock] }
  const hit = stepRacer(moving, idle, h, track)
  expect(hit.speed).toBeLessThan(moving.speed / 2)
  expect(Math.abs(hit.x)).toBeGreaterThan(rock.radius)
  const turn = { ...idle, steer: 1 }
  expect(stepRacer(hit, turn, h, track).edge).toBe(0)
  let a = stepRacer(initialState(), idle, h, track)
  expect(a.stumble).toBeGreaterThan(0)
  for (let i = 0; i < 120 && a.stumble > 0; i++) a = stepRacer(a, idle, h, track)
  expect(a.stumble).toBe(0)
  expect(a.falls).toBe(0)
  expect(stepRacer(a, turn, h, track).edge).toBeGreaterThan(0)
  for (let i = 0; i < 300; i++) a = stepRacer(a, idle, h, track)
  expect(a.s).toBeGreaterThan(20)
  expect(a.protection).toBe(0)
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

it.each(SKIER_CLASSES)('builds tuck speed smoothly and carves without braking on %s', level => {
  const track = plane(CLASSES[level].slope, level)
  function within(value: number, min: number, max: number) {
    expect(value).toBeGreaterThanOrEqual(min)
    expect(value).toBeLessThanOrEqual(max)
  }
  for (const n of [10, 60, 95]) {
    const ability = getHandling(getControlProfile({ speed: n, turning: n, balance: n, stamina: n, strength: n }))
    const step = (r: typeof moving, input = idle) => stepRacer(r, input, ability, track)
    let glide = initialState()
    for (let i = 0; i < 60 / STEP; i++) glide = step(glide)
    const gain = (r: typeof moving) => (r.speed - glide.speed) * 3.6
    let held = glide, tapped = glide
    for (let i = 1; i <= 15 / STEP; i++) {
      const next = step(held, { ...idle, tuck: true })
      expect(next.speed - held.speed).toBeLessThan(3 * STEP)
      held = next
      tapped = step(tapped, { ...idle, tuck: i % 12 < 6 })
      expect(tapped.speed).toBeLessThanOrEqual(held.speed)
      if (i === 1 / STEP) within(gain(held), 6, 9)
      if (i === 2 / STEP) within(gain(held), 9, level === 'olympic' ? 14.5 : 14)
    }
    // Olympic recovery pushes still help the slowest skier at cruising speed.
    const minimum = level === 'olympic' && glide.speed < CLASSES[level].skateSpeed ? 10.4 : 11
    expect(gain(held)).toBeGreaterThanOrEqual(Math.max(minimum, .15 * glide.speed * 3.6))
    expect(gain(held)).toBeLessThanOrEqual(Math.max(12.25, .25 * glide.speed * 3.6))
    let released = held
    for (let i = 1; i <= 3 / STEP; i++) {
      const next = step(released)
      expect(next.speed).toBeLessThan(released.speed)
      released = next
      if (i === 1 / STEP) expect(gain(released)).toBeGreaterThan(.15 * gain(held))
    }
    expect(Math.abs(gain(released))).toBeLessThan(.2 * gain(held))

    function loss(seconds: number, reverse: boolean, brake = false) {
      const ticks = Math.round(seconds / STEP)
      let state = glide, slowest = glide.speed
      for (let i = 0; i < 2 * ticks + 2 / STEP; i++) {
        const steer = brake ? 0 : i < ticks ? 1 : reverse && i < 2 * ticks ? -1 : 0
        state = step(state, { steer, brake: brake && i < ticks, tuck: false })
        slowest = Math.min(slowest, state.speed)
      }
      return 100 * (1 - slowest / glide.speed)
    }
    within(loss(.2, true), 0, 2)
    within(loss(.45, true), 1.5, 6)
    within(loss(.9, true), 3, 13)
    expect(loss(1.5, false)).toBeLessThan(.4 * loss(1, false, true))
  }
})

it('slides farther on ice and returns from deep snow', () => {
  const slide = { ...moving, vx: 5, speed: Math.hypot(moving.speed, 5) }
  const ice = createIce(createRng(1), { s: 0, x: 0, length: 20, width: 10 }, 1)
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
  expect(straight.finishTime! + straight.missed * MISS_PENALTY).toBeGreaterThan(clean.finishTime! + 5)
})

it('calibrates drag at the reference pitch and responds to steep faces and benches', () => {
  for (const n of [10, 90]) {
    const ability = getHandling(getControlProfile({ speed: n, turning: n, balance: n, stamina: n, strength: n }))
    let state = initialState()
    const reference = plane(m.referencePitch)
    for (let i = 0; i < 60 * 45; i++) state = stepRacer(state, idle, ability, reference)
    // At terminal speed both terms of drag balance the downhill acceleration.
    const force = m.gravity * Math.sin(m.referencePitch * Math.PI / 180) - m.glide
    const v = state.speed + (force + m.glide) * STEP
    const excess = Math.max(0, v - m.dragOnset - m.dragScale * ability.maxSpeed)
    expect(force * (v / ability.maxSpeed) ** 2 + m.dragGrowth * excess ** 2).toBeCloseTo(force, 3)
    if (n === 10) expect(state.speed / ability.maxSpeed).toBeCloseTo(1, 2)
    else expect(state.speed).toBeLessThan(ability.maxSpeed)
    expect(state.speed).toBeCloseTo(Math.hypot(state.vs, state.vx, state.vy))
    const steep = plane(m.referencePitch + 16), bench = plane(m.referencePitch - 14)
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

it('leaves a drop, cannot brake or edge in flight and records normal impact only at touchdown', () => {
  const track = { ...generateCourse('advanced', 28), obstacles: [], gates: [], ice: [] }
  const strong = getHandling(getControlProfile({ speed: 60, turning: 60, balance: 60, stamina: 60, strength: 60 }))
  const p = track.features.find(p => p.kind === 'drop')!
  const s = p.s - p.length / 2
  const { y, ds } = track.surface(s, p.x)
  let state = { ...initialState(), s, x: p.x, y, vs: 22, vy: 22 * ds, speed: 22 * Math.hypot(1, ds) }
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

it.each(['drop', 'moguls'])('launches from %s and lands in the reserved distance', kind => {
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

it('tumbles without steering, lies still, gets up sooner with training and regains control under protection', () => {
  for (const [balance, strength, seconds] of [[0, 0, 2.6], [1, 0, 1.65], [1, 1, 1.5]] as const) {
    const handling = { ...h, balance, strength }
    let state = { ...moving, elapsed: 4 }
    fall(state, handling, 'skier')
    const turn = { steer: 1, tuck: true, brake: false }
    const first = stepRacer(state, turn, handling, course)
    expect(first.s).toBeGreaterThan(state.s)
    expect(first.speed).toBeLessThan(state.speed)
    expect(first.edge).toBe(0)
    expect(first.tucking).toBe(false)
    expect(state.fall!.time).toBe(0)
    for (let i = 0; i < 45; i++) state = stepRacer(state, turn, handling, course)
    expect(state.speed).toBe(0)
    const stopped = state.s
    while (state.fall && state.elapsed < 8) state = stepRacer(state, turn, handling, course)
    expect(state.elapsed - 4).toBeCloseTo(seconds, 1)
    expect(state.s).toBe(stopped)
    expect(state.protection).toBeCloseTo(2)
    state = stepRacer(state, turn, handling, course)
    expect(state.edge).toBeGreaterThan(0)
    expect(state.s).toBeGreaterThan(stopped)
    for (let i = 0; i < CONTACT.protection / STEP; i++) state = stepRacer(state, idle, handling, course)
    expect(state.protection).toBe(0)
    expect(state.falls).toBe(1)
  }
})

it('falls on hard rock and hard landings, respects hardness and clears clustered solids even under protection', () => {
  const rock = { s: 1.4, x: 0, radius: 1, kind: 'rock', solid: true, hardness: 1, height: 2 } as const
  const track = { ...course, obstacles: [rock, { ...rock, x: 2 }, { ...rock, s: 2, x: 4 }] }
  const start = { ...moving, elapsed: 5 }
  const basic = { ...h, balance: 0, strength: 0 }
  let hit = stepRacer(start, idle, basic, track)
  expect(hit.fall?.source).toBe('obstacle')
  const brush = stepRacer(start, idle, basic, { ...track, obstacles: [{ ...rock, hardness: .1 }] })
  expect(brush.stumble).toBeGreaterThan(0)
  expect(brush.fall).toBeNull()
  const protectedHit = stepRacer({ ...start, protection: 1 }, idle, basic, track)
  expect(protectedHit.fall).toBeNull()
  expect(protectedHit.speed).toBeLessThan(moving.speed / 2)
  expect(findImpact(protectedHit, protectedHit, track)).toBeNull()
  for (let i = 0; i < 360; i++) {
    expect(findImpact(hit, hit, track)).toBeNull()
    hit = stepRacer(hit, idle, basic, track)
  }
  expect(hit.falls).toBe(1)
  expect(hit.s).toBeGreaterThan(10)
  const jump = { ...start, airborne: true, y: .01, vy: -20 }
  expect(stepRacer(jump, idle, basic, course).fall?.source).toBe('landing')
  expect(stepRacer({ ...jump, protection: 1 }, idle, basic, course).fall).toBeNull()
  expect(stepRacer({ ...jump, vy: -8 }, idle, basic, course).fall).toBeNull()
})

it('clears a solid immediately when landing inside its footprint', () => {
  const log = { kind: 'log', s: .2, x: 0, height: .4, radius: .3, solid: true, hardness: .7,
    axis: { s: 0, x: 2 } } as const
  const track = { ...plane(0), obstacles: [log] }
  const state = { ...moving, airborne: true, y: .41, vy: -30, elapsed: 5 }
  const next = stepRacer(state, idle, { ...h, balance: 0, strength: 0 }, track)
  expect(next.fall?.source).toBe('landing')
  expect(next.airborne).toBe(false)
  expect(next.impact?.obstacle).toBe(log)
  expect(findImpact(next, next, track)).toBeNull()
})

it.each(SKIER_CLASSES)('keeps moving without input after falls and misses on %s', level => {
  let misses = 0, falls = 0, slowest = 0
  for (let seed = 0; seed < 40; seed++) {
    const track = generateCourse(level, seed)
    // A skier needs a master podium to reach the Olympic course.
    for (const n of level === 'olympic' ? [20, 30] : [0, 10]) {
      const handling = getHandling(getControlProfile({ speed: n, turning: n, balance: n, stamina: n, strength: n }))
      let state = initialState()
      while (state.finishTime === null && state.elapsed < TIME_LIMIT) {
        const next = stepRacer(state, idle, handling, track, STEP, seed)
        if (!state.fall && next.s <= state.s) throw Error('Stall at ' + state.s)
        state = next
      }
      misses += state.missed
      falls += state.falls
      slowest = Math.max(slowest, state.elapsed)
      expect(state.finishTime, 'seed ' + seed + ' s ' + state.s).not.toBeNull()
    }
  }
  console.log(level, { slowest, misses, falls })
  expect(misses).toBeGreaterThan(0)
  expect(falls).toBeGreaterThan(0)
})

it.each(['advanced', 'expert', 'master', 'olympic'] as const)('gives real air at %s speed but rolls over the lip slowly', level => {
  const speed = CLASSES[level].speed
  const handling = getHandling(getControlProfile({ speed: 90, turning: 90, balance: 90, stamina: 90, strength: 90 }))
  let shortest = Infinity
  for (let seed = 0; seed < 40; seed++) {
    const track = generateCourse(level, seed)
    for (const p of track.features) {
      if (p.kind !== 'drop') continue
      const lip = p.s - p.length / 2
      for (const approach of [0, .1, .2, .3, .4]) {
        const s = lip - approach
        const { y, ds } = track.surface(s, p.x)
        for (const v of [5, speed]) {
          const vs = v / Math.hypot(1, ds)
          let state = { ...initialState(), speed: v, vs, s, x: p.x, y, vy: vs * ds }
          let air = 0
          while (state.s < lip + TERRAIN.dropFace || state.airborne) {
            if (state.elapsed > 3) throw Error('Failed to clear drop at ' + lip)
            state = stepRacer(state, idle, handling, track)
            if (state.airborne) air++
          }
          if (v === speed) shortest = Math.min(shortest, air * STEP)
          else expect(air).toBe(0)
        }
      }
    }
  }
  console.log(level, { shortest })
  expect(shortest).toBeLessThan(1)
  expect(shortest).toBeGreaterThanOrEqual(.3)
})

it.each(['moguls', 'ruts'] as const)('softens the speed and grip loss on %s with balance', kind => {
  const field = { kind, x: 0, s: 50, width: 9, length: 18, height: kind === 'ruts' ? -.06 : .11 }
  const snow = addRelief(course, [field])
  const state = { ...moving, s: 50, y: snow.height(50, 0), vx: 2, vs: 23, speed: 24 }
  function losses(balance: number) {
    const handling = getHandling(getControlProfile({ speed: 80, turning: 50, balance, stamina: 50, strength: 50 }))
    const smooth = stepRacer(state, idle, handling, { ...course, ...snow, surface(s, x) {
      const { y, ds, dx } = snow.surface(s, x)
      return { y, ds, dx }
    } })
    const rough = stepRacer(state, idle, handling, { ...course, ...snow })
    expect(rough.fall).toBeNull()
    return { speed: smooth.speed - rough.speed, slip: rough.vx - smooth.vx }
  }
  const low = losses(0), high = losses(100)
  expect(low.speed).toBeGreaterThan(high.speed)
  expect(low.slip).toBeGreaterThan(high.slip)
  expect(high.speed).toBeGreaterThan(0)
  expect(high.slip).toBeGreaterThan(0)
})
