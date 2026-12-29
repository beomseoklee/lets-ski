import * as T from 'three'
import { expect, it, vi } from 'vitest'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { EFFECTS as e, STEP } from './config'
import { createEffects, edgeLoad } from './effects'
import { createRace, stepRace } from './race'
import { createScene } from './scene'
import type { RacerState } from './types'

const render = vi.fn<(scene: T.Scene, camera: T.PerspectiveCamera) => void>()
vi.mock('three', async importOriginal => ({
  ...await importOriginal<typeof import('three')>(),
  WebGLRenderer: class {
    domElement = document.createElement('canvas')
    setPixelRatio() {}
    setSize() {}
    render = render
    dispose() {}
    forceContextLoss() {}
  },
}))

function setup(skierClass: typeof SKIER_CLASSES[number] = 'expert') {
  const race = createRace({ skierClass, seed: 73, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 65, turning: 65, balance: 65, stamina: 65, strength: 65 }) })
  race.phase = 'racing'
  race.countdown = 0
  const scene = new T.Scene()
  const effects = createEffects(scene, race)
  const mesh = (name: string) => scene.getObjectByName(name) as T.Mesh
  const data = (name: string, attr = 'position') => mesh(name).geometry.getAttribute(attr) as T.BufferAttribute
  function move(patch: Partial<RacerState>, brake = false) {
    const player = race.racers[0]!
    const state = { ...player.state, ...patch }
    const racers = [{ ...player, state }, ...race.racers.slice(1)]
    effects.step(race, { ...race, racers }, brake)
    player.state = state
  }
  return { race, scene, effects, mesh, data, move }
}

it('reuses fixed buffers through a long eight-skier descent, including row and track wraps', () => {
  const { race, scene, effects, mesh, data } = setup('master')
  const buffers = scene.children.map(child => data(child.name).array)
  const detail = mesh('detail') as unknown as T.InstancedMesh
  const transforms = detail.instanceMatrix.array
  const camera = new T.Vector3()
  let current = race
  for (let i = 0; i < 9000 && current.phase !== 'finished'; i++) {
    const previous = current
    current = stepRace(previous, { steer: 0, brake: false, tuck: false })
    effects.step(previous, current, false)
    const player = current.racers[0]!.state
    if (i % 10 === 0) effects.draw(camera.set(player.x, player.y + 4, 7 - player.s), false)
  }
  expect(current.racers[0]!.state.s).toBeGreaterThan(1000)
  expect(scene.children.map(child => child.name)).toEqual(['tracks', 'spray', 'detail', 'snowfall'])
  scene.children.forEach((child, i) => expect(data(child.name).array).toBe(buffers[i]))
  expect(detail.instanceMatrix.array).toBe(transforms)
  expect(detail.count).toBe(e.detail.rows * e.detail.perRow)
  expect(data('spray').count).toBe(e.spray.count)
  expect(data('snowfall').count).toBe(e.flakes.master)
  const tracks = data('tracks')
  const slots = (length: number) => Math.ceil(length / e.tracks.spacing)
  expect(tracks.count).toBe(8 * (slots(120) + 7 * slots(50)))
  expect(tracks.array.every(Number.isFinite)).toBe(true)
  expect(-tracks.getZ(0)).toBeGreaterThan(800)
  const matrix = new T.Matrix4()
  for (let i = 0; i < detail.count; i++) {
    detail.getMatrixAt(i, matrix)
    expect(matrix.getMaxScaleOnAxis() * 2).toBeLessThan(.15)
    expect(-matrix.elements[14]).toBeGreaterThan(current.racers[0]!.state.s - 15)
  }
})

it('lays paired curved tracks on the terrain and never bridges an airborne gap', () => {
  const { race, move, data } = setup()
  const x = race.racers[0]!.state.x
  move({ s: 1.3 })
  move({ s: 2.5, x: x + .7, heading: .6 })
  move({ s: 4, airborne: true })
  move({ s: 10, airborne: false, landingImpact: 3 })
  move({ s: 11, landingImpact: 0 })
  const points = data('tracks')
  expect(points.getX(4) - points.getX(0)).toBeCloseTo(2 * e.tracks.skiOffset)
  expect(points.getX(26)).toBeGreaterThan(points.getX(2))
  expect(-points.getZ(32)).toBeGreaterThan(9)
  for (let i = 0; i < 40; i++) {
    const s = -points.getZ(i)
    expect(s < 3 || s > 9).toBe(true)
    expect(points.getY(i)).toBeCloseTo(race.course.height(s, points.getX(i)) + e.tracks.lift, 4)
  }
})

it('scales with skid, edge and speed, bursts once per event and fades under gravity', () => {
  const { move, data, race } = setup()
  const player = { ...race.racers[0]!.state, speed: 15, edge: .4 }
  const base = edgeLoad(player, false)
  expect(base).toBeGreaterThan(0)
  for (const patch of [{ speed: 25 }, { edge: 1 }, { vx: 4 }])
    expect(edgeLoad({ ...player, ...patch }, false)).toBeGreaterThan(base)
  expect(edgeLoad({ ...player, airborne: true }, true)).toBe(0)
  const colors = data('spray', 'color'), points = data('spray')
  const visible = () => colors.array.filter((v, i) => i % 4 === 3 && v > 0).length
  move({ speed: 22 }, true)
  expect(visible()).toBe(e.spray.burst)
  const y = points.getY(0)
  move({}, true)
  const up = points.getY(0) - y
  expect(visible()).toBeLessThan(e.spray.burst * 2)
  move({ stumble: 1 })
  expect(points.getY(0) - y).toBeLessThan(2 * up)
  expect(visible()).toBeGreaterThanOrEqual(e.spray.burst * 2)
  move({ airborne: true })
  move({ airborne: false, landingImpact: 2 })
  expect(visible()).toBeGreaterThanOrEqual(e.spray.burst * 3)
  expect(colors.getW(0)).toBeLessThan(1)
  for (let i = 0; i < 60; i++) move({ speed: 0, landingImpact: 0 })
  expect(visible()).toBe(0)
})

it('freezes on redraw without ticks and switches weather live', () => {
  const { data, effects, mesh, move } = setup()
  const camera = new T.Vector3(0, 4, 7)
  expect(setup('beginner').data('snowfall').count).toBeLessThan(data('snowfall').count)
  move({ s: 1, speed: 35, vs: 35 }, true)
  effects.draw(camera, false)
  const names = ['snowfall', 'tracks', 'spray']
  const snapshot = names.map(name => data(name).array.slice())
  effects.draw(camera, false)
  names.forEach((name, i) => expect(data(name).array).toEqual(snapshot[i]))
  for (const reduced of [true, false]) {
    effects.draw(camera, reduced)
    expect(mesh('snowfall').visible).toBe(!reduced)
    expect(mesh('tracks').visible).toBe(true)
    expect(mesh('spray').visible).toBe(true)
  }
})

it('drops extra FOV and roll on a preference change and frees every effect resource', () => {
  const preference = { matches: false }
  vi.stubGlobal('matchMedia', () => preference)
  const { race } = setup()
  const view = createScene(document.createElement('div'), race)
  view.draw(race, race, 1, STEP)
  const baseFov = render.mock.lastCall![1].fov
  Object.assign(race.racers[0]!.state, { speed: 35, edge: .8 })
  view.draw(race, race, 1, STEP)
  const [scene, camera] = render.mock.lastCall!
  expect(camera.fov).toBeGreaterThan(baseFov)
  expect(camera.rotation.z).not.toBe(0)
  preference.matches = true
  view.draw(race, race, 1, STEP)
  vi.unstubAllGlobals()
  expect(camera.fov).toBe(baseFov)
  expect(camera.rotation.z).toBe(0)
  expect(scene.getObjectByName('snowfall')!.visible).toBe(false)
  const disposed = vi.fn()
  for (const name of ['tracks', 'spray', 'snowfall', 'detail']) {
    const obj = scene.getObjectByName(name) as T.InstancedMesh<T.BufferGeometry, T.Material>
    obj.geometry.addEventListener('dispose', disposed)
    obj.material.addEventListener('dispose', disposed)
    if (obj.isInstancedMesh) obj.addEventListener('dispose', disposed)
  }
  view.dispose()
  expect(disposed).toHaveBeenCalledTimes(9)
})

it.each(SKIER_CLASSES)('overlaps the painted sky with fixed, unfogged ridges on %s', skierClass => {
  const { race } = setup(skierClass)
  const { course } = race
  const host = document.createElement('div')
  const backdrop = new T.Texture()
  const view = createScene(host, race, { backdrop, snow: null })
  const state = race.racers[0]!.state
  const ray = new T.Raycaster()
  for (const [width, height] of [[1600, 900], [600, 500]] as const) {
    Object.defineProperties(host, {
      clientWidth: { configurable: true, value: width }, clientHeight: { configurable: true, value: height },
    })
    view.resize()
    for (const s of [0, course.length / 2, course.length]) {
      const x = course.center(s)
      Object.assign(state, { s, x, y: course.height(s, x), speed: s ? 35 : 0 })
      view.draw(race, race, 1, 1)
      const [scene, camera] = render.mock.lastCall!
      scene.updateMatrixWorld()
      const sky = scene.getObjectByName('skyline')!
      const ridges = scene.getObjectsByProperty('name', 'foothills') as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>[]
      expect(ridges).toHaveLength(4)
      const floor = scene.getObjectByName('valley')!.position.y
      const finish = course.height(course.length, course.center(course.length))
      // Look through the gully to the water, including from above the finish arch.
      const water = scene.getObjectByName('river')!
      const lake = new T.Vector3(0, floor + 1, -course.length - e.valley.river)
      ray.set(camera.position, lake.clone().sub(camera.position).normalize())
      const snow = scene.getObjectsByProperty('name', 'piste').filter(mesh => mesh.visible)
      expect(ray.intersectObjects([water, ...snow, ...ridges])[0]?.object.name).toBe(water.name)
      lake.project(camera)
      expect(Math.abs(lake.x)).toBeLessThan(1)
      expect(lake.y).toBeGreaterThan(0)
      expect(lake.y).toBeLessThan(.7)
      for (const ridge of ridges) {
        expect(ridge.material.fog).toBe(false)
        expect(ridge.matrixWorld.equals(new T.Matrix4())).toBe(true)
        ridge.geometry.computeBoundingBox()
        expect(ridge.geometry.boundingBox!.max.y).toBeLessThan(finish)
      }
      const outer = ridges.at(-1)!
      const vertices = outer.geometry.getAttribute('position')
      // The outer crest must have painted mountains behind it across the full view.
      const columns = vertices.count / 7
      const p = new T.Vector3()
      let left = false, right = false
      for (let i = columns * 3; i < columns * 4; i++) {
        p.fromBufferAttribute(vertices, i)
        expect(p.y).toBeGreaterThan(floor)
        ray.set(camera.position, p.clone().sub(camera.position).normalize())
        p.project(camera)
        if (p.z > 1 || Math.abs(p.x) > 1) continue
        if (p.x < -.75) left = true
        if (p.x > .75) right = true
        const hit = ray.intersectObject(sky)[0]
        expect(hit?.uv?.y).toBeGreaterThan(e.valley.crop)
        // The lowest central peak across the five paintings is at about v=.43.
        if (Math.abs(p.x) < .2) expect(hit?.uv?.y).toBeLessThan(.4)
      }
      expect(left && right).toBe(true)
    }
  }
  view.dispose()
  backdrop.dispose()
})

it('throws a larger snow burst on falling, then trails spray only while sliding', () => {
  const { data, move } = setup()
  const visible = () => data('spray', 'color').array.filter((v, i) => i % 4 === 3 && v > 0).length
  move({ falls: 1, speed: 16, fall: { source: 'skier', time: 0, duration: 2 } })
  expect(visible()).toBe(e.spray.fallBurst)
  expect(visible()).toBeGreaterThan(e.spray.burst)
  move({})
  expect(visible()).toBeGreaterThan(e.spray.fallBurst)
  expect(visible()).toBeLessThan(2 * e.spray.fallBurst)
  for (let i = 0; i < 60; i++) move({ speed: 0 })
  expect(visible()).toBe(0)
})

it('throws snow to the outside of a turn, more when faster, harder or braking', () => {
  function plume(patch: Partial<RacerState>, brake = false, reduced = false) {
    const { move, data, effects, race } = setup()
    const start = race.racers[0]!.state
    effects.draw(new T.Vector3(), reduced)
    // Stay on clean snow and level skis so only the turn decides the side.
    race.course.ice = []
    for (let i = 0; i < 20; i++) move({ ...patch, vs: patch.speed!, x: start.x }, brake)
    const points = data('spray'), colors = data('spray', 'color')
    let left = 0, right = 0
    for (let i = 0; i < points.count; i++) {
      if (colors.getW(i) <= 0) continue
      if (points.getX(i) < start.x) left++
      else right++
    }
    return { left, right, all: left + right }
  }
  const turn = plume({ speed: 22, edge: .8 }), other = plume({ speed: 22, edge: -.8 })
  expect(turn.left).toBeGreaterThan(5 * turn.right)
  expect(other.right).toBeGreaterThan(5 * other.left)
  expect(plume({ speed: 10, edge: .8 }).all).toBeLessThan(turn.all * .7)
  expect(plume({ speed: 22, edge: .2 }).all).toBeLessThan(turn.all * .7)
  expect(plume({ speed: 22, edge: .8 }, true).all).toBeGreaterThan(turn.all * 1.5)
  const calm = plume({ speed: 22, edge: .8 }, false, true).all
  expect(calm).toBeGreaterThan(0)
  expect(calm).toBeLessThan(turn.all * .4)
})

it('gives nearby rivals lighter spray and distant ones none', () => {
  function rival(gap: number) {
    const { race, effects, data } = setup()
    race.course.ice = []
    const [player, other] = race.racers
    const a = { ...other!.state, s: player!.state.s + gap, speed: 22, vs: 22, edge: .8 }
    for (let i = 0; i < 20; i++) {
      const next = { ...race, racers: race.racers.map(r => r === other ? { ...r, state: { ...a } } : r) }
      effects.step({ ...race, racers: race.racers.map(r => r === other ? { ...r, state: a } : r) }, next, false)
    }
    return data('spray', 'color').array.filter((v, i) => i % 4 === 3 && v > 0).length
  }
  expect(rival(10)).toBeGreaterThan(5)
  expect(rival(10)).toBeLessThan(e.spray.rate / 3 * e.spray.rival * 1.2)
  expect(rival(e.spray.ahead + 5)).toBe(0)
  expect(rival(-e.spray.behind - 5)).toBe(0)
})
