import { expect, it, vi } from 'vitest'
import * as T from 'three'
import { getControlProfile } from '../skier'
import { generateCourse } from './course'
import { landscape } from './models'
import { createRace, stepRace } from './race'
import { createScene } from './scene'

const render = vi.fn<(scene: T.Scene, camera: T.PerspectiveCamera) => void>()
const release = vi.fn()
const lose = vi.fn()
vi.mock('three', async importOriginal => ({
  ...await importOriginal<typeof import('three')>(),
  WebGLRenderer: class {
    domElement = document.createElement('canvas')
    render = render
    dispose = release
    forceContextLoss = lose
  },
}))

it('builds the landscape batches and places both poles at each simulated gate', () => {
  const course = generateCourse('master', 2)
  const scene = new T.Scene()
  const { slope, horizon } = landscape(scene, course)
  scene.updateMatrixWorld()

  function batch(parent: T.Group, type: string) {
    const matches = parent.children.filter((child): child is T.InstancedMesh =>
      child instanceof T.InstancedMesh && child.geometry.type === type)
    expect(matches, type).toHaveLength(1)
    const mesh = matches[0]!
    expect(mesh.instanceColor?.count).toBe(mesh.count)
    return mesh
  }
  const boxes = batch(slope, 'BoxGeometry')
  const foliage = batch(slope, 'ConeGeometry')
  const rocks = batch(slope, 'DodecahedronGeometry')
  const peaks = batch(horizon, 'ConeGeometry')
  const roadsideTrees = 2 * Math.ceil((course.length + 150 + 16) / 4)
  expect(boxes.count).toBeGreaterThan(roadsideTrees + 6 * course.gates.length)
  expect(rocks.count).toBe(course.obstacles.filter(o => o.kind === 'rock').length)
  expect(foliage.count).toBe(3 * (roadsideTrees + course.obstacles.length - rocks.count))
  expect(peaks.count).toBe(38)

  const matrix = new T.Matrix4()
  foliage.getMatrixAt(0, matrix)
  const up = new T.Vector3(0, 1, 0)
  expect(up.clone().transformDirection(matrix.premultiply(slope.matrixWorld)).distanceTo(up)).toBeLessThan(1e-6)

  const poles: { x: number, y: number, s: number, color: number }[] = []
  for (let i = 0; i < boxes.count; i++) {
    boxes.getMatrixAt(i, matrix)
    const size = new T.Vector3().setFromMatrixScale(matrix)
    if (size.y !== 3 || size.x > .2) continue
    const { x, y, z } = new T.Vector3().setFromMatrixPosition(matrix)
    const color = new T.Color()
    boxes.getColorAt(i, color)
    poles.push({ x, y, s: -z, color: color.getHex() })
  }
  expect(poles).toHaveLength(2 * course.gates.length)
  course.gates.forEach(({ s, x, width }, i) => {
    for (const side of [-1, 1]) {
      const pole = poles.find(p => Math.abs(p.s - s) < .001 && Math.abs(p.x - (x + side * width / 2)) < .001)
      expect(pole?.y).toBe(1.5)
      expect(pole?.color).toBe(i % 2 ? 0x034bec : 0xf31539)
    }
  })
})

it('projects positive steering to screen right and disposes the actual scene graph', () => {
  const race = createRace({ skierClass: 'master', seed: 2, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 60, turning: 60, balance: 60, stamina: 60 }) })
  race.phase = 'racing'
  race.racers[0]!.state.speed = 20
  const host = document.createElement('div')
  const view = createScene(host, race)
  let next = race
  for (let i = 0; i < 30; i++) next = stepRace(next, { steer: 1, tuck: false, brake: false })
  view.draw(race, next, .5, 1 / 60)
  const [scene, camera] = render.mock.calls[0]!
  scene.updateMatrixWorld()
  const slope = camera.parent!
  const piste = slope.children.find(child => child instanceof T.Mesh && child.geometry.type === 'BufferGeometry')!
  const ray = new T.Raycaster(new T.Vector3(.1, 5, -1), new T.Vector3(0, -1, 0))
  expect(ray.intersectObject(piste)).toHaveLength(1)
  const player = slope.getObjectByName('skier-0')!
  expect(player.position.x).toBeCloseTo(next.racers[0]!.state.x / 2)
  expect(player.getWorldPosition(new T.Vector3()).y).toBeLessThan(0)
  const screen = player.getWorldPosition(new T.Vector3()).project(camera)
  expect(screen.x).toBeGreaterThan(0)
  expect(Math.abs(screen.y)).toBeLessThan(1)
  expect(camera.position.y).toBeGreaterThan(0)
  const disposed = vi.fn()
  let resources = 0
  scene.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    object.geometry.addEventListener('dispose', disposed)
    object.material.addEventListener('dispose', disposed)
    resources += 2
    if (object instanceof T.InstancedMesh) {
      object.addEventListener('dispose', disposed)
      resources++
    }
  })
  view.dispose()
  expect(resources).toBeGreaterThan(0)
  expect(disposed).toHaveBeenCalledTimes(resources)
  expect(release).toHaveBeenCalledOnce()
  expect(lose).toHaveBeenCalledOnce()
  expect(host.childElementCount).toBe(0)
})
