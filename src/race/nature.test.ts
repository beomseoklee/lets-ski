import * as T from 'three'
import { expect, it } from 'vitest'
import { SKIER_CLASSES } from '../skier'
import { MOUNTAIN, NATURE } from './config'
import { generateCourse } from './course'
import { landscape } from './models'
import { createNature } from './nature'

const kinds = ['tree', 'rock', 'stump', 'log'] as const
const counts = { tree: 8, rock: 6, stump: 4, log: 4 }

function shapes(kind: typeof kinds[number], seed = 5) {
  const parent = new T.Group()
  const nature = createNature(parent, seed)
  for (let i = 0; i < counts[kind]; i++) nature.add(kind, i, new T.Matrix4(), 0)
  nature.finish()
  return parent.children as T.InstancedMesh[]
}

const radii = (mesh: T.Mesh, low: number, high: number) => {
  const p = mesh.geometry.getAttribute('position')
  const found = []
  for (let i = 0; i < p.count; i++)
    if (p.getY(i) >= low && p.getY(i) <= high) found.push(Math.hypot(p.getX(i), p.getZ(i)))
  return Math.max(...found)
}

it('fits every trunk, rock and stump to its solid circle at each detail level', () => {
  for (const mesh of shapes('tree')) {
    // Skis and bodies meet the trunk below the boughs.
    if (mesh.userData.index !== 3 && mesh.userData.index < 6 || mesh.userData.level) continue
    expect(radii(mesh, -1, 2.2)).toBeGreaterThan(.8)
    expect(radii(mesh, -1, 2.2)).toBeLessThan(1.2)
  }
  for (const kind of ['rock', 'stump'] as const) {
    for (const mesh of shapes(kind)) {
      const widest = radii(mesh, 0, 3)
      expect(widest, kind).toBeGreaterThan(.85)
      expect(widest, kind).toBeLessThan(1.15)
      mesh.geometry.computeBoundingBox()
      const { min, max } = mesh.geometry.boundingBox!
      expect(max.y).toBeGreaterThan(kind === 'rock' ? 1.4 : NATURE.stump)
      expect(max.y).toBeLessThan(kind === 'rock' ? 2.1 : 3)
      // Buried deep enough to meet the snow on the steepest slope.
      expect(min.y).toBeLessThan(-.4)
    }
  }
})

it('lays logs along their solid axis with round ends and snow on top', () => {
  for (const mesh of shapes('log')) {
    const p = mesh.geometry.getAttribute('position')
    let end = 0, below = 0
    for (let i = 0; i < p.count; i++) {
      end = Math.max(end, Math.abs(p.getY(i)))
      below = Math.max(below, -p.getZ(i))
    }
    expect(end).toBeGreaterThan(NATURE.log + .5)
    expect(end).toBeLessThan(NATURE.log + 1.1)
    expect(below).toBeGreaterThan(.75)
    expect(below).toBeLessThan(1.1)
  }
})

it('shades smoothly, thins out with distance and gives each race its own shapes', () => {
  for (const kind of kinds) {
    const meshes = shapes(kind), other = shapes(kind, 6)
    expect(meshes).toHaveLength(counts[kind] * NATURE.levels.length)
    for (let i = 0; i < meshes.length; i += NATURE.levels.length) {
      const triangles = NATURE.levels.map((_, level) => meshes[i + level]!.geometry.index!.count / 3)
      expect(triangles[0]).toBeGreaterThan(triangles[1]!)
      expect(triangles[1]).toBeGreaterThan(triangles[2]!)
      expect(triangles[2]).toBeLessThan(500)
      const { position, color, normal } = meshes[i]!.geometry.attributes
      // Neighbouring faces share vertices and normals, so no facets show.
      expect(triangles[0]).toBeGreaterThan(position!.count * 1.2)
      expect(color!.count).toBe(position!.count)
      expect([...normal!.array].every(Number.isFinite)).toBe(true)
      expect(other[i]!.geometry.getAttribute('position').array).not.toEqual(position!.array)
      expect(shapes(kind)[i]!.geometry.getAttribute('position').array).toEqual(position!.array)
    }
    expect((meshes[0]!.material as T.MeshLambertMaterial).flatShading).toBe(false)
  }
})

it.each(SKIER_CLASSES)('stands one shape on each obstacle and never repeats beside itself on %s', level => {
  const course = generateCourse(level, 7)
  const { slope, drawDistance } = landscape(new T.Scene(), course, undefined, 7)
  const meshes = slope.children.filter((o): o is T.InstancedMesh =>
    o instanceof T.InstancedMesh && (kinds as readonly string[]).includes(o.name))
  const matrix = new T.Matrix4(), at = new T.Vector3()
  const found = new Map<string, { kind: string, index: number, r: number }>()
  for (let s = 0; s <= course.length; s += 60) {
    drawDistance(s)
    const seen = new Set<string>()
    for (const mesh of meshes) {
      expect(mesh.visible).toBe(mesh.count > 0)
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix)
        at.setFromMatrixPosition(matrix)
        const away = Math.hypot(-at.z - s, at.x - course.center(-at.z))
        const far = NATURE.levels[mesh.userData.level]!
        if (far < MOUNTAIN.draw) expect(away).toBeLessThan(far)
        if (mesh.userData.level) expect(away).toBeGreaterThanOrEqual(NATURE.levels[mesh.userData.level - 1]!)
        const key = at.x.toFixed(2) + ',' + at.z.toFixed(2)
        expect(seen.has(key)).toBe(false)
        seen.add(key)
        found.set(key, { kind: mesh.name, index: mesh.userData.index, r: matrix.getMaxScaleOnAxis() })
      }
    }
  }
  const last: Record<string, number[]> = {}
  for (const { kind, s, x, radius, axis } of course.obstacles) {
    const shape = found.get(Math.fround(x).toFixed(2) + ',' + Math.fround(-s).toFixed(2))!
    expect(shape?.kind).toBe(kind)
    if (!axis) expect(shape.r / radius).toBeCloseTo(1, 0)
    const recent = last[kind] ??= []
    expect(recent.slice(-3)).not.toContain(shape.index)
    recent.push(shape.index)
  }
  for (const kind of kinds) if ((last[kind]?.length ?? 0) > 25) expect(new Set(last[kind]).size).toBe(counts[kind])
})
