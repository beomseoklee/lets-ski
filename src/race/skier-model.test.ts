import * as T from 'three'
import { expect, it, vi } from 'vitest'
import { CONTACT, FIGURE as f, STEP } from './config'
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
  expect(meshes.length).toBeLessThanOrEqual(16)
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
  expect(triangles).toBeLessThanOrEqual(9000)
})

it('shares all geometry across eight independently fading skiers and releases it once per race', () => {
  const racers = Array.from({ length: 8 }, (_, id) => figure(id))
  const player = racers[0]!
  player.setOverlap(true)
  for (const racer of racers.slice(1)) {
    racer.meshes.forEach((m, i) => expect(m.geometry).toBe(player.meshes[i]!.geometry))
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

it('keeps boots and hands attached with knees forward and elbows back and out', () => {
  const { pose, limbs, checkJoints } = figure()
  for (const edge of [-1, -.5, 0, .5, 1]) {
    for (const stance of [{ speed: 0 }, {}, { tucking: true }, { airborne: true },
      { lastInput: { brake: true, steer: edge, tuck: false } }]) {
      pose({ edge, ...stance })
      checkJoints()
      for (const { side, shin, thigh, ski, arm, sleeve, glove } of limbs) {
        const ankle = new T.Vector3(0, f.ankle, 0).applyQuaternion(ski.quaternion).add(ski.position)
        expect(shin.position.z).toBeLessThan((ankle.z + thigh.position.z) / 2)
        expect(sleeve.position.z).toBeGreaterThan((arm.position.z + glove.position.z) / 2)
        expect(sleeve.position.x * side).toBeGreaterThan((arm.position.x + glove.position.x) * side / 2)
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
