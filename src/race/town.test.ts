import { OBB } from 'three/addons/math/OBB.js'
import * as T from 'three'
import { expect, it } from 'vitest'
import { EFFECTS, MOUNTAIN, TOWN } from './config'
import { generateCourse } from './course'
import { landscape } from './models'
import { createTown, hazeRamps } from './town'

const course = generateCourse('olympic', 19)
const end = course.length
const floor = course.height(end, course.center(end)) - MOUNTAIN.valleyDepth
const valley = EFFECTS.valley

function town(seed = 7, occasion = true) {
  const group = new T.Group()
  createTown(group, course, floor, seed, new T.Color(), occasion)
  return group.children as T.InstancedMesh[]
}

function boxes(meshes: T.InstancedMesh[], name: string) {
  const mesh = meshes.find(m => m.name === 'town-' + name)!
  mesh.geometry.computeBoundingBox()
  return Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new T.Matrix4()
    mesh.getMatrixAt(i, matrix)
    return mesh.geometry.boundingBox!.clone().applyMatrix4(matrix)
  })
}

it('keeps the village and valley visible from the master start', () => {
  function haze(kind: keyof typeof hazeRamps, distance: number) {
    let value = 0
    for (const [start, end, weight] of hazeRamps[kind]) {
      value += weight * (kind === 'valley' ? T.MathUtils.smoothstep(distance, start, end)
        : T.MathUtils.inverseLerp(start, end, T.MathUtils.clamp(distance, start, end)))
    }
    return value
  }
  expect(haze('town', 400)).toBe(0)
  expect(haze('town', 1200)).toBeCloseTo(.15)
  for (const distance of [Math.hypot(2200, 1270), 3500, 5200]) {
    expect(haze('town', distance)).toBeLessThanOrEqual(.3)
    if (distance <= 3500) expect(haze('valley', distance)).toBeLessThanOrEqual(.45)
  }
  expect(haze('valley', 4400)).toBeLessThan(.9)
  expect(haze('valley', 5200)).toBeGreaterThan(.98)
})

it('repeats the village and colours without consuming course randomness', () => {
  const snapshot = (seed: number) => town(seed).map(m => [m.instanceMatrix.array, m.instanceColor!.array])
  expect(snapshot(17)).toEqual(snapshot(17))
  expect(snapshot(17)).not.toEqual(snapshot(18))
})

it('keeps the Olympic town within budget and reserves the crowd and arch for events', () => {
  const meshes = town()
  expect(meshes.length).toBeLessThanOrEqual(20)
  let triangles = 0
  for (const mesh of meshes) {
    expect(mesh).toBeInstanceOf(T.InstancedMesh)
    expect(mesh.material).toMatchObject({ fog: false, depthTest: true })
    triangles += mesh.count * (mesh.geometry.index?.count ?? mesh.geometry.attributes.position!.count) / 3
  }
  expect(triangles).toBeLessThanOrEqual(120000)
  expect(boxes(meshes, 'crowd')).toHaveLength(320)
  expect(boxes(meshes, 'arch')).toHaveLength(4)
  expect(town(7, false).some(m => /crowd|arch/.test(m.name))).toBe(false)
})

it.each([2, 19, 323])('grounds separate lots off the streets, piste and lake for seed %i', seed => {
  const meshes = town(seed)
  const lots = boxes(meshes, 'house')
  function footprints(name: string, padding: number) {
    const mesh = meshes.find(m => m.name === 'town-' + name)!
    return Array.from({ length: mesh.count }, (_, i) => {
      const matrix = new T.Matrix4()
      mesh.getMatrixAt(i, matrix)
      const box = new OBB(new T.Vector3(), new T.Vector3(.5, .5, .5)).applyMatrix4(matrix)
      box.halfSize.addScalar(padding)
      return box
    })
  }
  const roads = footprints('street', 0)
  const homes = footprints('house', 1.6)
  expect(lots.length).toBeGreaterThanOrEqual(80)
  expect(lots.length).toBeLessThanOrEqual(100)
  expect(homes.filter(b => b.halfSize.x > 12)).toHaveLength(4)
  const headings = homes.map(b => Math.round(b.rotation.elements[0] ** 2 * 12))
  expect(new Set(headings).size).toBeGreaterThan(9)
  for (const [i, b] of lots.entries()) {
    expect(b.min.y).toBeCloseTo(floor)
    expect(-b.max.z).toBeGreaterThan(end + valley.toe)
    expect(-b.min.z).toBeLessThan(end + valley.lakeDistance - 1.35 * valley.lakeDepth)
    const footprint = homes[i]!
    expect(roads.some(r => footprint.intersectsOBB(r))).toBe(false)
    expect(homes.slice(i + 1).some(other => footprint.intersectsOBB(other))).toBe(false)
  }
  for (const tree of boxes(meshes, 'pine')) {
    expect(tree.min.y).toBeLessThan(floor)
    expect(tree.max.y).toBeGreaterThan(floor + 4)
  }
  for (const shape of ['lift', 'crowd', 'arch', 'fence']) {
    const bases = boxes(meshes, shape).filter((b, i) => {
      const size = b.getSize(new T.Vector3())
      if (shape === 'lift') return size.y >= TOWN.cableHeight - .01 && size.x < 1 && size.z < 1
      if (shape === 'crowd') return !(i % 2)
      return size.y > size.z && size.y > size.x
    })
    expect(bases.length).toBeGreaterThan(1)
    for (const b of bases) {
      const { x, z } = b.getCenter(new T.Vector3())
      expect(b.min.y).toBeCloseTo(course.height(-z, x), 2)
      expect(Math.abs(x - course.center(-z))).toBeGreaterThan(course.halfWidth)
    }
  }
})

it('has an irregular ice shore and descending snow without a backdrop texture', () => {
  const { slope } = landscape(new T.Scene(), course)
  const lake = slope.getObjectByName('lake') as T.Mesh
  const p = lake.geometry.getAttribute('position')
  const radii = Array.from({ length: 128 }, (_, i) => {
    const k = p.count - 129 + i
    return Math.hypot(p.getX(k) / valley.lakeWidth, (-p.getZ(k) - end - valley.lakeDistance) / valley.lakeDepth)
  })
  expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(.2)
  let y = Infinity
  for (const mesh of slope.children) {
    if (!(mesh instanceof T.Mesh) || mesh.name !== 'piste') continue
    const vertices = mesh.geometry.getAttribute('position')
    for (let i = 0; i < vertices.count; i++) {
      const s = -vertices.getZ(i)
      if (s < end || Math.abs(vertices.getX(i) - course.center(s)) > .01) continue
      const height = Math.max(floor, vertices.getY(i))
      expect(height).toBeLessThanOrEqual(y)
      y = height
    }
  }
  expect(y).toBe(floor)
})
