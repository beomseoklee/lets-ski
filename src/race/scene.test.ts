import { expect, it, vi } from 'vitest'
import * as T from 'three'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { generateCourse } from './course'
import { landscape, skier } from './models'
import { createRace, stepRace } from './race'
import { createScene } from './scene'

const render = vi.fn<(scene: T.Scene, camera: T.PerspectiveCamera) => void>()
const release = vi.fn()
const lose = vi.fn()
vi.mock('three', async importOriginal => ({
  ...await importOriginal<typeof import('three')>(),
  WebGLRenderer: class {
    domElement = document.createElement('canvas')
    setPixelRatio() {}
    setSize() {}
    render = render
    dispose = release
    forceContextLoss = lose
  },
}))

function fullArt() {
  return {
    snow: new T.Texture(), ice: new T.Texture(), backdrop: new T.Texture(),
    pine: new T.Texture(), rock: new T.Texture(),
  }
}

it('gives the player a red jacket and navy helmet and keeps rivals clear of both reds', () => {
  function colours(id: number) {
    const parts = skier(id).body.children.filter((part): part is T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> =>
      part instanceof T.Mesh)
    // The torso and helmet are the largest box and rounded part respectively.
    const volume = ({ scale }: T.Mesh) => scale.x * scale.y * scale.z
    parts.sort((a, b) => volume(b) - volume(a))
    const jacket = parts.find(part => part.geometry instanceof T.BoxGeometry)!
    const helmet = parts.find(part => part.geometry instanceof T.IcosahedronGeometry)!
    return { jacket: jacket.material.color, helmet: helmet.material.color }
  }
  function distance(a: T.Color, b: T.Color) {
    const x = a.clone().convertLinearToSRGB()
    const y = b.clone().convertLinearToSRGB()
    return Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b)
  }

  const player = colours(0)
  expect(distance(player.jacket, new T.Color(0xf0201a))).toBeLessThan(.1)
  expect(distance(player.helmet, new T.Color(0x1f2f5e))).toBeLessThan(.1)
  for (let id = 1; id < 8; id++) {
    const { jacket } = colours(id)
    expect(distance(jacket, player.jacket)).toBeGreaterThan(.4)
    expect(distance(jacket, new T.Color(0xed180e))).toBeGreaterThan(.4)
  }
})

it.each([true, false])('builds landscape batches and simulated gates with art=%s', withArt => {
  const textures = withArt ? fullArt() : undefined
  const course = generateCourse('master', 2)
  const scene = new T.Scene()
  const { slope, horizon } = landscape(scene, course, textures)
  scene.updateMatrixWorld()

  function batch(parent: T.Group, type: string, map: T.Texture | null = null) {
    const matches = parent.children.filter((child): child is T.InstancedMesh =>
      child instanceof T.InstancedMesh && child.geometry.type === type && child.material.map === map)
    expect(matches, type).toHaveLength(1)
    const mesh = matches[0]!
    expect(mesh.instanceColor?.count).toBe(mesh.count)
    return mesh
  }
  const boxes = batch(slope, 'BoxGeometry')
  const roadsideTrees = 2 * Math.ceil((course.length + 150 + 16) / 4)
  const rocks = course.obstacles.filter(o => o.kind === 'rock')
  const trees = course.obstacles.filter(o => o.kind === 'tree')
  const pineCount = roadsideTrees + trees.length
  const markers = 2 * (Math.ceil((course.length + 150) / 12) + 1)
  const finish = 2 + 4 * course.halfWidth
  expect(boxes.count).toBe(2 * markers + 13 * course.ice.length + 6 * course.gates.length
    + 1 + finish + (textures ? 0 : pineCount))

  const matrix = new T.Matrix4()
  const up = new T.Vector3(0, 1, 0)
  if (textures) {
    expect(batch(slope, 'BoxGeometry', textures.ice).count).toBe(course.ice.length)
    expect(horizon.children).toHaveLength(1)
    const sky = horizon.children[0]
    expect(sky instanceof T.Mesh && sky.material.map).toBe(textures.backdrop)
    for (const [kind, obstacles, offset, pixels] of [
      ['pine', trees, roadsideTrees, 768], ['rock', rocks, 0, 512],
    ] as const) {
      const pictures = batch(slope, 'PlaneGeometry', textures[kind])
      expect(pictures.count).toBe(offset + obstacles.length)
      obstacles.forEach(({ x, s }, i) => {
        pictures.getMatrixAt(offset + i, matrix)
        const foot = new T.Vector3(0, -.5 + 12 / pixels, 0).applyMatrix4(matrix)
        expect(foot.distanceTo(new T.Vector3(x, 0, -s))).toBeLessThan(.001)
        expect(up.clone().transformDirection(matrix.premultiply(slope.matrixWorld)).distanceTo(up)).toBeLessThan(1e-6)
      })
    }
  } else {
    const foliage = batch(slope, 'ConeGeometry')
    expect(foliage.count).toBe(3 * pineCount)
    expect(batch(slope, 'DodecahedronGeometry').count).toBe(rocks.length)
    expect(batch(horizon, 'ConeGeometry').count).toBe(38)
    foliage.getMatrixAt(0, matrix)
    expect(up.clone().transformDirection(matrix.premultiply(slope.matrixWorld)).distanceTo(up)).toBeLessThan(1e-6)
  }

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
      expect(pole?.color).toBe(i % 2 ? 0x0757ed : 0xed180e)
    }
  })
})

it('projects positive steering to screen right and disposes the actual scene graph', () => {
  const race = createRace({ skierClass: 'master', seed: 2, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 60, turning: 60, balance: 60, stamina: 60, strength: 60 }) })
  race.phase = 'racing'
  race.racers[0]!.state.speed = 20
  const host = document.createElement('div')
  const textures = fullArt()
  const disposeMap = vi.fn()
  for (const texture of Object.values(textures)) texture.addEventListener('dispose', disposeMap)
  const view = createScene(host, race, textures)
  let next = race
  for (let i = 0; i < 30; i++) next = stepRace(next, { steer: 1, tuck: false, brake: false })
  view.draw(race, next, .5, 1 / 60)
  const [scene, camera] = render.mock.lastCall!
  scene.updateMatrixWorld()
  const slope = camera.parent!
  const piste = slope.children.find(child => child instanceof T.Mesh && child.geometry.type === 'BufferGeometry')!
  expect(piste instanceof T.Mesh && piste.material.map).toBe(textures.snow)
  const ray = new T.Raycaster(new T.Vector3(.1, 5, -1), new T.Vector3(0, -1, 0))
  expect(ray.intersectObject(piste)).toHaveLength(1)
  const player = slope.getObjectByName('skier-0')!
  expect(player.position.x).toBeCloseTo((race.racers[0]!.state.x + next.racers[0]!.state.x) / 2)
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
  expect(disposeMap).not.toHaveBeenCalled()
  expect(resources).toBeGreaterThan(0)
  expect(disposed).toHaveBeenCalledTimes(resources)
  expect(release).toHaveBeenCalledOnce()
  expect(lose).toHaveBeenCalledOnce()
  expect(host.childElementCount).toBe(0)
})

it.each(SKIER_CLASSES)('frames the start and keeps every simulated skier visible on %s', skierClass => {
  const options = { skierClass, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 60, turning: 60, balance: 60, stamina: 60, strength: 60 }) }
  // Exercise the widest view needed, looking down the piste from an outside lane.
  let race = createRace({ ...options, seed: 0 })
  for (let seed = 1; seed < 64 && Math.abs(race.racers[0]!.state.x) < 5; seed++)
    race = createRace({ ...options, seed })
  expect(Math.abs(race.racers[0]!.state.x)).toBeGreaterThan(5)
  const host = document.createElement('div')
  const view = createScene(host, race)
  function check(start: boolean) {
    view.draw(race, race, 1, 1 / 60)
    const [scene, camera] = render.mock.lastCall!
    scene.updateMatrixWorld()
    if (start) expect(camera.position.x).toBe(race.racers[0]!.state.x)
    expect(camera.far).toBeGreaterThan(race.course.length)
    for (const { id, state } of race.racers) {
      const root = scene.getObjectByName('skier-' + id)!
      expect(root.visible).toBe(true)
      expect(root.position.toArray()).toEqual([state.x, 0, -state.s])
      if (!start) continue
      root.traverse(child => {
        if (child instanceof T.Mesh) expect(child.material.fog).toBe(false)
      })
      const bounds = new T.Box3().setFromObject(root)
      bounds.applyMatrix4(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
      expect(bounds.min.x).toBeGreaterThan(-1)
      expect(bounds.max.x).toBeLessThan(1)
      expect(bounds.min.y).toBeGreaterThan(-1)
      expect(bounds.max.y).toBeLessThan(1)
    }
    return scene
  }
  for (const [width, height] of [[1600, 900], [600, 500]]) {
    Object.defineProperties(host, {
      clientWidth: { configurable: true, value: width }, clientHeight: { configurable: true, value: height },
    })
    view.resize()
    check(true)
  }
  race.phase = 'racing'
  for (let i = 0; i < 360; i++) race = stepRace(race, { steer: 0, tuck: false, brake: false })
  check(false)
  const player = race.racers[0]!.state
  const rival = race.racers[1]!.state
  Object.assign(rival, { x: player.x, s: player.s, missSlow: 1, edge: 0 })
  race.racers[2]!.state.s = player.s + 300
  race.racers[3]!.state.s = player.s - 10
  const scene = check(false)
  const body = scene.getObjectByName('skier-1')!.children[0]!
  const material = (body.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>).material
  expect(body.rotation.z).not.toBe(0)
  expect(material.transparent).toBe(true)
  expect(material.opacity).toBeGreaterThan(0)
  expect(material.opacity).toBeLessThan(1)
  rival.x += 5
  rival.missSlow = 0
  check(false)
  expect(body.rotation.z).toBe(0)
  expect(material.transparent).toBe(false)
  expect(material.opacity).toBe(1)
  view.dispose()
})
