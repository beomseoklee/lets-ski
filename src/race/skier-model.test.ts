import * as T from 'three'
import { expect, it, vi } from 'vitest'
import { CONTACT, FIGURE as f, START_PUSH, STEP } from './config'
import { DEFAULT_LOOK, EQUIPMENT_SLOTS } from '../skier'
import { gearLook } from './gear-look'
import { initialState } from './physics'
import { skier } from './skier-model'
import type { RacerState } from './types'

function figure(id = 0) {
  const model = skier(id)
  const meshes: T.Mesh<T.BufferGeometry, T.Material>[] = []
  model.root.traverse(o => { if (o instanceof T.Mesh) meshes.push(o) })
  const limbs = [-1, 1].map((side, i) => {
    const part = (name: string) => meshes.filter(m => m.name === name)[i]!
    return { side, thigh: part('thigh'), shin: part('shin'), ski: part('ski'),
      arm: part('arm'), sleeve: part('sleeve'), glove: part('glove') }
  })
  function pose(state: Partial<RacerState>, reduced = false, dt = 5) {
    const racer = { ...initialState(), speed: 25, ...state }
    model.pose(racer, racer, 1, dt, reduced)
    model.root.updateMatrixWorld()
  }
  function checkJoints() {
    expect(meshes.every(mesh => mesh.matrixWorld.elements.every(Number.isFinite))).toBe(true)
    for (const { thigh, shin, ski, arm, sleeve, glove } of limbs) {
      const end = (mesh: T.Mesh, length: number) => mesh.localToWorld(new T.Vector3(0, -length, 0))
      const ankle = ski.localToWorld(new T.Vector3(0, f.ankle, 0))
      expect(end(thigh, f.thigh).distanceTo(end(shin, 0))).toBeLessThan(.001)
      expect(end(shin, f.shin).distanceTo(ankle)).toBeLessThan(.01)
      expect(end(arm, f.upperArm).distanceTo(end(sleeve, 0))).toBeLessThan(.001)
      expect(end(sleeve, f.forearm).distanceTo(end(glove, 0))).toBeLessThan(.001)
    }
  }
  const hips = model.root.getObjectByName('hips')!
  return { ...model, pose, hips, limbs, checkJoints, meshes: [...meshes, model.shadow] }
}

it('builds a smooth, human-sized skier within the mesh and triangle budgets including the shadow', () => {
  const { root, meshes, hips } = figure()
  const bounds = new T.Box3().setFromObject(root, true)
  const head = new T.Box3().setFromObject(root.getObjectByName('helmet')!, true)
  expect(bounds.min.y).toBeCloseTo(0, 3)
  expect(bounds.max.y).toBeGreaterThan(1.72)
  expect(bounds.max.y).toBeLessThan(1.78)
  const heads = bounds.max.y / (head.max.y - head.min.y)
  expect(heads).toBeGreaterThan(6.8)
  expect(heads).toBeLessThan(7.6)
  expect((hips.position.y - f.ankle) / bounds.max.y).toBeCloseTo(.5, 1)
  expect(meshes.length).toBeLessThanOrEqual(18)
  expect(new Set(meshes.map(m => m.material)).size).toBeLessThanOrEqual(2)
  let triangles = 0
  for (const { geometry, material } of meshes) {
    expect(geometry).not.toBeInstanceOf(T.BoxGeometry)
    expect(geometry.groups).toHaveLength(0)
    expect(geometry.getAttribute('normal').array.every(Number.isFinite)).toBe(true)
    if (material instanceof T.MeshStandardMaterial)
      expect(material).toMatchObject({ flatShading: false, vertexColors: true, fog: false })
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3
  }
  expect(triangles).toBeLessThanOrEqual(13000)
})

it('shares rival geometry across seven independently fading skiers and releases it once per race', () => {
  const racers = Array.from({ length: 8 }, (_, id) => figure(id))
  const player = racers[0]!
  player.setOverlap(true)
  for (const racer of racers.slice(1)) {
    racer.meshes.forEach((m, i) => expect(m.geometry).toBe(racers[1]!.meshes[i]!.geometry))
    expect(racer.body.material.opacity).toBe(1)
    expect(racer.shadow.material.opacity).toBeGreaterThan(player.shadow.material.opacity)
  }
  expect(player.body.material.opacity).toBeLessThan(1)
  const resources = racers.flatMap(({ meshes }) => meshes.flatMap(m => [m.geometry, m.material]))
  const disposals = Array.from(new Set(resources), resource => {
    const disposed = vi.fn()
    resource.addEventListener('dispose', disposed)
    return disposed
  })
  for (const resource of resources) resource.dispose()
  for (const disposed of disposals) expect(disposed).toHaveBeenCalledOnce()
  const next = figure()
  next.meshes.forEach((m, i) => expect(m.geometry).not.toBe(player.meshes[i]!.geometry))
  next.pose({ edge: -1 })
  next.checkJoints()
})

it('keeps the hands and boots connected and directs the knees forward through every stance', () => {
  const { pose, limbs, checkJoints } = figure()
  for (const edge of [-1, -.5, 0, .5, 1]) {
    for (const stance of [{ speed: 0 }, {}, { tucking: true }, { airborne: true },
      { lastInput: { brake: true, steer: edge, tuck: false } }]) {
      pose({ edge, ...stance })
      checkJoints()
      for (const { side, shin, thigh, ski, arm, sleeve, glove } of limbs) {
        const ankle = new T.Vector3(0, f.ankle, 0).applyQuaternion(ski.quaternion).add(ski.position)
        expect(shin.position.z).toBeLessThan((ankle.z + thigh.position.z) / 2)
        if (stance.tucking) {
          expect(sleeve.position.z).toBeLessThan(shin.position.z - .12)
          expect(sleeve.position.x * side).toBeLessThan(arm.position.x * side)
          expect(Math.abs(sleeve.position.y - glove.position.y)).toBeLessThan(.08)
          expect(glove.position.z).toBeLessThan(-.8)
        } else {
          expect(sleeve.position.z).toBeGreaterThan((arm.position.z + glove.position.z) / 2)
          expect(sleeve.position.x * side).toBeGreaterThan((arm.position.x + glove.position.x) * side / 2)
        }
      }
    }
  }
})

it('edges both skis, shortens the inside leg and counter-leans, then wedges the tails under braking', () => {
  const { pose, limbs, hips, body } = figure(5)
  for (const edge of [-1, 1]) {
    pose({ edge })
    expect(hips.position.x * edge).toBeGreaterThan(.25)
    expect(body.rotation.z * edge).toBeGreaterThan(0)
    const reach = (side: number) => {
      const { ski, thigh } = limbs.find(limb => limb.side === side)!
      expect(ski.rotation.z * edge).toBeLessThan(0)
      return new T.Vector3(0, f.ankle, 0).applyQuaternion(ski.quaternion).add(ski.position).distanceTo(thigh.position)
    }
    expect(reach(edge)).toBeLessThan(reach(-edge))
  }
  pose({ lastInput: { steer: 0, brake: true, tuck: false } })
  for (const { side, ski } of limbs) {
    const x = (z: number) => side * ski.localToWorld(new T.Vector3(0, 0, z)).x
    expect(x(-1)).toBeGreaterThan(0)
    expect(x(.8) - x(-1)).toBeGreaterThan(.3)
  }
})

it('folds into a tuck and opens the arms in flight, with no drift on pause or skipped frames', () => {
  const { pose, limbs, body, meshes, checkJoints } = figure()
  const matrices = () => meshes.flatMap(mesh => mesh.matrixWorld.toArray())
  pose({ tucking: true })
  expect(body.rotation.x).toBeLessThan(-1.25)
  for (const { glove } of limbs) expect(Math.abs(glove.position.x)).toBeLessThan(.1)
  const air = { airborne: true, edge: 1 }
  pose(air, false, STEP * 6)
  const afterSkip = matrices()
  pose(air, false, 0)
  expect(matrices()).toEqual(afterSkip)
  pose({ tucking: true })
  for (let i = 0; i < 6; i++) pose(air, false, STEP)
  matrices().forEach((v, i) => expect(v).toBeCloseTo(afterSkip[i]!, 8))
  pose(air)
  for (const { glove, ski } of limbs) {
    expect(Math.abs(glove.position.x)).toBeGreaterThan(.6)
    expect(ski.rotation.z).toBeCloseTo(0)
  }
  for (let i = 0; i < 60; i++) {
    pose({ stumble: 1, elapsed: i * STEP, edge: -1 }, false, STEP)
    checkJoints()
  }
  pose({ stumble: 1, elapsed: .12 }, true)
  expect(body.rotation.z).toBeCloseTo(0)
})

it.each([false, true])('clears the snow through the fall and plants hands to rise with reduced motion %s', reduced => {
  const { pose, root, hips, checkJoints, limbs } = figure()
  const duration = CONTACT.recovery - CONTACT.balanceGain - CONTACT.strengthGain
  let hand = Infinity, knee = Infinity
  const previous = limbs.map(() => new T.Vector3())
  for (let i = 0; i <= 180; i++) {
    const time = duration * i / 180
    pose({ speed: 0, fall: { time, duration, source: 'skier' } }, reduced)
    checkJoints()
    expect(new T.Box3().setFromObject(root, true).min.y).toBeGreaterThan(-.01)
    if (reduced) expect(Math.abs(hips.rotation.x)).toBeLessThanOrEqual(Math.PI / 2)
    limbs.forEach(({ sleeve, glove, shin }, j) => {
      if (i) expect(sleeve.position.distanceTo(previous[j]!)).toBeLessThan(.12)
      previous[j]!.copy(sleeve.position)
      if (time > duration - CONTACT.rise && hips.position.y > .3) {
        hand = Math.min(hand, glove.getWorldPosition(new T.Vector3()).y)
        knee = Math.min(knee, shin.getWorldPosition(new T.Vector3()).y)
      }
    })
  }
  expect(hand).toBeLessThan(.1)
  expect(knee).toBeLessThan(.13)
  expect(hips.position.y).toBeCloseTo(f.stand)
})

it('keeps the jacket visible from the chase position at rest, tucked, braking and airborne', () => {
  const { root, body, pose } = figure()
  const camera = new T.Vector3(0, 4, 7)
  const ray = new T.Raycaster()
  for (const stance of [{ speed: 0 }, {}, { tucking: true }, { airborne: true },
    { lastInput: { brake: true, steer: 0, tuck: false } }]) {
    pose(stance)
    for (const height of [.06, .18, .29, .38]) {
      const back = body.localToWorld(new T.Vector3(0, height, .14))
      ray.set(camera, back.sub(camera).normalize())
      expect(ray.intersectObject(root)[0]?.object.name).toBe('torso')
    }
  }
})

it('keeps the curved hem tucked just inside the trousers through turns, flight and recovery', () => {
  const { root, body, pose } = figure()
  const pelvis = root.getObjectByName('pelvis')!
  const hem = body.geometry.getAttribute('position')
  const ray = new T.Raycaster()
  const duration = CONTACT.recovery
  const recovery = Array.from({ length: 11 }, (_, i) => ({
    speed: 0, fall: { time: duration - CONTACT.rise * i / 10, duration, source: 'skier' as const },
  }))
  for (const stance of [{}, { tucking: true }, { airborne: true }, { edge: -1 }, { edge: 1, tucking: true },
    { lastInput: { brake: true, steer: 0, tuck: false } }, ...recovery]) {
    pose(stance)
    const center = pelvis.getWorldPosition(new T.Vector3())
    for (let i = 0; i < 29; i++) {
      const point = body.localToWorld(new T.Vector3().fromBufferAttribute(hem, i * 4))
      const inward = center.clone().sub(point).normalize()
      ray.set(point.clone().addScaledVector(inward, -.1), inward)
      const hit = ray.intersectObject(pelvis)[0]!
      expect(hit.distance).toBeLessThan(.1)
      expect(hit.point.distanceTo(point)).toBeLessThan(.033)
    }
  }
})

it('shows a rounded trouser seat directly below the jacket in a rear close-up', () => {
  const { root, hips, pose } = figure()
  pose({ tucking: true })
  const ray = new T.Raycaster()
  function back(y: number) {
    ray.set(hips.localToWorld(new T.Vector3(0, y, 1)), new T.Vector3(0, 0, -1))
    return ray.intersectObject(root)[0]!
  }
  const seat = back(0)
  expect(seat.object.name).toBe('pelvis')
  for (const y of [-.065, .065]) {
    const curve = back(y)
    expect(curve.object).toBe(seat.object)
    expect(curve.distance).toBeGreaterThan(seat.distance + .01)
  }
  expect(back(.14).object.name).toBe('torso')
})

it('shares only matching variants and keeps even mixed sets under 13k triangles with the marker', () => {
  const cache = new Map<string, T.BufferGeometry>()
  const base = skier(0, gearLook(), cache)
  const mixed = gearLook({ helmet: 'helmet-2', suit: 'suit-3', boots: 'boots-2', skis: 'skis-4', poles: 'poles-4' })
  const other = skier(0, mixed, cache)
  const face = { ...DEFAULT_LOOK, hair: 'hair-long', eyes: 'eyes-lashes' } as const
  const rival = skier(1, mixed, cache, face)
  expect(rival.marker).toBeUndefined()
  expect(rival.body.geometry).not.toBe(base.body.geometry)
  expect(other.body.geometry).not.toBe(base.body.geometry)
  expect(other.body.geometry).toBe(skier(0, { ...mixed, boots: gearLook().boots }, cache).body.geometry)
  const tiers = [1, 2, 3, 4].map(tier =>
    gearLook(Object.fromEntries(EQUIPMENT_SLOTS.map(slot => [slot, slot + '-' + tier]))))
  const checked = new Set<T.BufferGeometry>()
  let max = 0
  for (const { suit } of tiers) for (const { helmet } of tiers) for (const { poles } of tiers)
    for (const { boots } of tiers) for (const { skis } of tiers) {
      const model = skier(0, { suit, helmet, poles, boots, skis }, cache, face)
      let triangles = 0, meshes = 0
      for (const object of [model.root, model.shadow]) object.traverse(o => {
        if (!(o instanceof T.Mesh)) return
        triangles += o.geometry.index.count / 3
        meshes++
        if (!checked.has(o.geometry)) {
          expect(o.geometry.getAttribute('normal').array.every(Number.isFinite)).toBe(true)
          checked.add(o.geometry)
        }
      })
      expect(meshes).toBe(18)
      max = Math.max(max, triangles)
    }
  let count = 0
  rival.root.traverse(o => { if (o instanceof T.Mesh) count += o.geometry.index.count / 3 })
  expect(count + rival.shadow.geometry.index!.count / 3).toBeLessThanOrEqual(10000)
  expect(max).toBeLessThanOrEqual(13000)
  for (const part of cache.values()) part.dispose()
  expect(cache.size).toBe(0)
})

it('double-poles off the line, hands swinging from ahead to behind, then settles into the glide', () => {
  const { pose, body, limbs, checkJoints } = figure()
  const { duration, strokes } = START_PUSH
  const hand = () => limbs[0]!.glove.getWorldPosition(new T.Vector3())
  const swing = (reduced: boolean) => {
    const reach: number[] = [], lean: number[] = []
    for (let i = 1; i < 20; i++) {
      pose({ elapsed: duration * .85 * i / 20 }, reduced)
      checkJoints()
      for (const { glove } of limbs) {
        const basket = glove.localToWorld(new T.Vector3(0, -f.pole, 0))
        expect(basket.y).toBeGreaterThan(-.01)
      }
      reach.push(hand().z)
      lean.push(-body.rotation.x)
    }
    const span = (values: number[]) => Math.max(...values) - Math.min(...values)
    return { hands: span(reach), lean: span(lean), back: Math.max(...reach) }
  }
  const full = swing(false), calm = swing(true)
  expect(full.hands).toBeGreaterThan(.5)
  expect(full.lean).toBeGreaterThan(.5)
  expect(calm.hands).toBeLessThan(full.hands * .6)
  expect(calm.lean).toBeLessThan(full.lean * .5)
  // Even a held tuck waits for the push to finish.
  pose({ elapsed: duration / strokes, tucking: true })
  const reaching = hand()
  pose({ elapsed: duration + STEP })
  const settled = hand()
  pose({ elapsed: 10 })
  expect(settled.distanceTo(hand())).toBeLessThan(.001)
  expect(reaching.y).toBeGreaterThan(settled.y)
})

it.each([1, 2, 3, 4])('hides trousers inside cuff %i on both moving shins', tier => {
  const gear = gearLook({ boots: 'boots-' + tier })
  const model = skier(0, gear)
  const ray = new T.Raycaster()
  for (const stance of [{}, { tucking: true }, { lastInput: { brake: true, steer: 0, tuck: false } }]) {
    const state = { ...initialState(), speed: 25, ...stance }
    model.pose(state, state, 1, 5, false)
    model.root.updateMatrixWorld()
    for (const shin of model.root.getObjectsByProperty('name', 'shin')) {
      for (const drop of [.005, .045, .058]) for (let i = 0; i < 12; i++) {
        const a = (i + .25) * Math.PI / 6
        const center = shin.localToWorld(new T.Vector3(0, gear.boots.height - f.ankle - f.shin - drop, 0))
        const out = new T.Vector3(Math.sin(a), 0, Math.cos(a)).transformDirection(shin.matrixWorld)
        ray.set(center.clone().addScaledVector(out, .15), out.negate())
        const hit = ray.intersectObject(shin)[0]!
        expect(hit.distance).toBeLessThan(.071)
        expect((shin as T.Mesh).geometry.getAttribute('color').getX(hit.face!.a)).not.toBe(-2)
      }
    }
  }
})
