import { expect, it, vi } from 'vitest'
import * as T from 'three'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { CLASSES, FIGURE, MOUNTAIN, TERRAIN, VIEW } from './config'
import { generateCourse, racingLine } from './course'
import { landscape } from './models'
import { skier } from './skier-model'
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
    const { root, body } = skier(id)
    const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader } as T.WebGLProgramParametersWithUniforms
    body.material.onBeforeCompile(shader, {} as T.WebGLRenderer)
    const palette: T.Color[] = shader.uniforms.kit!.value
    expect(shader.vertexShader).toContain('vColor.rgb = kit[')
    function colour(name: string) {
      const mesh = root.getObjectByName(name) as T.Mesh
      const colors = mesh.geometry.getAttribute('color')
      for (let i = 0; i < colors.count; i++) {
        const red = colors.getX(i)
        if (red < 0) return palette[-red - 1]!
      }
      throw new Error('Missing suit colour on ' + name)
    }
    return { jacket: colour('torso'), helmet: colour('helmet'), trousers: colour('thigh'), skis: colour('ski') }
  }
  function distance(a: T.Color, b: T.Color) {
    const x = a.clone().convertLinearToSRGB()
    const y = b.clone().convertLinearToSRGB()
    return Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b)
  }

  const player = colours(0)
  expect(distance(player.jacket, new T.Color(0xf0201a))).toBeLessThan(.1)
  expect(distance(player.helmet, new T.Color(0x1f2f5e))).toBeLessThan(.1)
  expect(player.trousers.getHex()).toBe(0x1f2f5e)
  expect(player.skis.getHex()).toBe(0xf0201a)
  const rivals = [0x0958d4, 0x388646, 0xf2b90c, 0x7135be, 0x07889c, 0x80542e, 0xce318e]
  for (let id = 1; id < 8; id++) {
    const { jacket, helmet, trousers } = colours(id)
    expect(jacket.getHex()).toBe(rivals[id - 1])
    expect(helmet.getHex()).toBe(jacket.getHex())
    expect(trousers.getHex()).toBe(jacket.getHex())
    expect(distance(jacket, player.jacket)).toBeGreaterThan(.4)
    expect(distance(jacket, new T.Color(0xed180e))).toBeGreaterThan(.4)
  }
})

it('keeps tiered flank pines beyond solid trees and distant woods visible at the start', () => {
  const course = generateCourse('beginner', 2)
  const { slope, drawDistance } = landscape(new T.Scene(), course)
  const forest = slope.getObjectByName('forest') as T.InstancedMesh
  const woods = slope.getObjectByName('woods') as T.InstancedMesh
  const edge = course.halfWidth + TERRAIN.forestGap + TERRAIN.forestDepth + TERRAIN.clearing
  const base = new T.Matrix4(), tip = new T.Matrix4()
  const colors = new Set<number>()
  let near = 0, far = 0
  expect(forest.count % 3).toBe(0)
  for (let i = 0; i < forest.count; i += 3) {
    forest.getMatrixAt(i, base)
    forest.getMatrixAt(i + 2, tip)
    const { x, z } = new T.Vector3().setFromMatrixPosition(base)
    const offset = Math.abs(x - course.center(-z))
    expect(offset - base.elements[0]).toBeGreaterThan(edge)
    if (offset < (edge + MOUNTAIN.width) / 2) near++
    else far++
    const height = tip.elements[13] + tip.elements[5] / 2 - course.height(-z, x)
    expect(height).toBeGreaterThanOrEqual(5)
    expect(height).toBeLessThanOrEqual(11)
    const color = new T.Color()
    forest.getColorAt(i, color)
    colors.add(color.getHex())
  }
  expect(far).toBeGreaterThan(near)
  expect(colors.size).toBeGreaterThan(1)
  const count = woods.count
  drawDistance(0)
  expect(woods.count).toBe(count)
  expect(woods.material).toMatchObject({ type: 'MeshBasicMaterial', fog: false })
})

it.each([true, false])('builds landscape batches and simulated gates with art=%s', withArt => {
  const textures = withArt ? fullArt() : undefined
  const course = generateCourse('master', 2)
  const scene = new T.Scene()
  const { slope, horizon, drawDistance, markGate } = landscape(scene, course, textures)
  scene.updateMatrixWorld()

  function batch(parent: T.Group, type: string, map: T.Texture | null = null) {
    const matches = parent.children.filter((child): child is T.InstancedMesh =>
      child instanceof T.InstancedMesh && child.name !== 'forest' && child.geometry.type === type && child.material.map === map)
    expect(matches, type).toHaveLength(1)
    const mesh = matches[0]!
    expect(mesh.instanceColor?.count).toBe(mesh.count)
    return mesh
  }
  const chunks = slope.children.filter(child => child.name === 'piste')
  expect(chunks.length).toBeGreaterThan(course.length / MOUNTAIN.chunk)
  expect(slope.rotation.x).toBe(0)
  const ice = slope.children.filter((child): child is T.Mesh<T.BufferGeometry, T.MeshBasicMaterial> => child instanceof T.Mesh && child.name === 'ice')
  expect(ice.length).toBe(course.ice.length)
  for (const patch of ice) {
    expect(patch.material.map).toBe(textures?.ice ?? null)
    const positions = patch.geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i += 7) {
      const y = course.height(-positions.getZ(i), positions.getX(i))
      expect(positions.getY(i) - y).toBeCloseTo(.025, 3)
    }
  }
  const drops = course.features.filter(p => p.kind === 'drop')
  const lips = slope.getObjectsByProperty('name', 'drop') as T.Mesh[]
  expect(lips).toHaveLength(drops.length)
  lips.forEach((mesh, i) => {
    const p = drops[i]!
    const points = mesh.geometry.getAttribute('position')
    expect(-(points.getZ(0) + points.getZ(points.count - 1)) / 2).toBeCloseTo(p.s - p.length / 2, 3)
  })
  const boxes = batch(slope, 'BoxGeometry')
  const rocks = course.obstacles.filter(o => o.kind === 'rock')
  const trees = course.obstacles.filter(o => o.kind === 'tree')
  const pineCount = trees.length
  const markers = 2 * (Math.ceil((course.length + 150) / MOUNTAIN.markerSpacing) + 1)
  const finish = 2 + 4 * course.halfWidth
  expect(boxes.count).toBe(2 * markers + 6 * course.gates.length
    + finish)
  const logs = course.obstacles.filter(o => o.kind === 'log')
  const stumps = course.obstacles.filter(o => o.kind === 'stump')
  expect(batch(slope, 'CylinderGeometry').count).toBe(logs.length + 2 * stumps.length + (textures ? 0 : pineCount))
  const caps = batch(slope, 'IcosahedronGeometry')
  const ends = logs.flatMap(o => [-1, 1].map(sign =>
    ({ s: o.s + sign * o.axis!.s, x: o.x + sign * o.axis!.x, radius: o.radius }))).sort((a, b) => a.s - b.s)
  expect(ends.length).toBeGreaterThan(0)
  expect(caps.count).toBe(ends.length)
  ends.forEach(({ s, x, radius }, i) => {
    const transform = new T.Matrix4()
    caps.getMatrixAt(i, transform)
    const center = new T.Vector3().setFromMatrixPosition(transform)
    expect(center.distanceTo(new T.Vector3(x, course.height(s, x) + radius, -s))).toBeLessThan(.001)
    expect(new T.Vector3().setFromMatrixScale(transform).x).toBeCloseTo(radius)
  })
  const shadows = batch(slope, 'CircleGeometry')
  expect(shadows.count).toBe(course.obstacles.length)
  drawDistance(0)
  expect(shadows.count).toBe(course.obstacles.filter(o => o.s <= MOUNTAIN.draw).length)
  expect(chunks.some(chunk => !chunk.visible)).toBe(true)
  drawDistance(course.length)
  expect(shadows.count).toBe(course.obstacles.length)

  const matrix = new T.Matrix4()
  const up = new T.Vector3(0, 1, 0)
  if (textures) {
    expect(horizon.children).toHaveLength(1)
    const sky = horizon.children[0]
    expect(sky instanceof T.Mesh && sky.material.map).toBe(textures.backdrop)
    for (const [kind, obstacles, pixels] of [
      ['pine', trees, 768], ['rock', rocks, 512],
    ] as const) {
      const pictures = batch(slope, 'PlaneGeometry', textures[kind])
      expect(pictures.count).toBe(obstacles.length)
      obstacles.forEach(({ x, s }, i) => {
        pictures.getMatrixAt(i, matrix)
        const foot = new T.Vector3(0, -.5 + 12 / pixels, 0).applyMatrix4(matrix)
        expect(foot.distanceTo(new T.Vector3(x, course.height(s, x), -s))).toBeLessThan(.001)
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

  const poles: { x: number, y: number, s: number, color: number, width: number, index: number }[] = []
  for (let i = 0; i < boxes.count; i++) {
    boxes.getMatrixAt(i, matrix)
    const size = new T.Vector3().setFromMatrixScale(matrix)
    if (size.y !== 3 || size.x > .2) continue
    const { x, y, z } = new T.Vector3().setFromMatrixPosition(matrix)
    const color = new T.Color()
    boxes.getColorAt(i, color)
    poles.push({ x, y, s: -z, color: color.getHex(), width: size.x, index: i })
  }
  expect(poles).toHaveLength(2 * course.gates.length)
  const line = slope.getObjectByName('gate-line')!
  const arrows = slope.getObjectByName('gate-arrows')!
  course.gates.forEach(({ s, x, width }, i) => {
    markGate(i)
    for (const side of [-1, 1]) {
      const pole = poles.find(p => Math.abs(p.s - s) < .001 && Math.sign(p.x - x) === side)!
      const edge = x + side * width / 2
      expect(pole.x - side * pole.width / 2).toBeCloseTo(edge, 4)
      expect(pole.y).toBeCloseTo(course.height(s, pole.x) + 1.5, 3)
      expect(pole.color).toBe(i % 2 ? 0x0757ed : 0xed180e)
      for (const part of [1, 2]) {
        boxes.getMatrixAt(pole.index + part, matrix)
        const inner = new T.Vector3(-side / 2, 0, 0).applyMatrix4(matrix)
        expect((inner.x - edge) * side).toBeGreaterThan(0)
      }
      const end = line.localToWorld(new T.Vector3(side / 2, 0, 0))
      expect(end.x).toBeCloseTo(edge)
      expect(end.y).toBeCloseTo(course.height(s, edge) + .04)
      expect(end.z).toBeCloseTo(-s)
      const arrow = arrows.children[side < 0 ? 0 : 1]!.getWorldPosition(new T.Vector3())
      expect(arrow.x).toBeCloseTo(edge)
      expect(arrow.z).toBeCloseTo(-s)
    }
  })
  markGate(course.gates.length)
  expect(line.visible || arrows.visible).toBe(false)
})

it('projects positive steering to screen right and disposes the actual scene graph', () => {
  const race = createRace({ skierClass: 'master', seed: 2, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 60, turning: 60, balance: 60, stamina: 60, strength: 60 }) })
  race.phase = 'racing'
  Object.assign(race.racers[0]!.state, { vs: 20, speed: 20 })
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
  const piste = scene.getObjectByName('piste')!
  expect(piste instanceof T.Mesh && piste.material.map).toBe(textures.snow)
  const ray = new T.Raycaster(new T.Vector3(.1, 5, -1.3), new T.Vector3(0, -1, 0))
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
  const shared = new Set<T.Material | T.BufferGeometry>()
  for (const { id } of race.racers) {
    scene.getObjectByName('skier-' + id)!.traverse(object => {
      if (object instanceof T.Mesh) {
        shared.add(object.geometry)
        shared.add(object.material)
      }
    })
    shared.add((scene.getObjectByName('shadow-' + id) as T.Mesh).geometry)
  }
  scene.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    object.geometry.addEventListener('dispose', disposed)
    object.material.addEventListener('dispose', disposed)
    if (!shared.has(object.geometry)) resources++
    if (!shared.has(object.material)) resources++
    if (object instanceof T.InstancedMesh) {
      object.addEventListener('dispose', disposed)
      resources++
    }
  })
  view.dispose()
  expect(disposeMap).not.toHaveBeenCalled()
  expect(resources).toBeGreaterThan(0)
  expect(disposed).toHaveBeenCalledTimes(resources + shared.size)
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
      expect(root.position.toArray()).toEqual([state.x, state.airborne ? state.y : race.course.height(state.s, state.x), -state.s])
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
  const body = scene.getObjectByName('skier-1')!.getObjectByName('torso')!
  const material = (body as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>).material
  const wobble = body.rotation.z
  expect(wobble).not.toBe(0)
  expect(material.transparent).toBe(true)
  expect(material.opacity).toBeGreaterThan(0)
  expect(material.opacity).toBeLessThan(1)
  rival.x += 5
  rival.missSlow = 0
  check(false)
  expect(body.rotation.z).not.toBe(wobble)
  expect(material.transparent).toBe(false)
  expect(material.opacity).toBe(1)
  view.dispose()
})

it.each(SKIER_CLASSES)('follows the fall line above the ground with the horizon in view on %s', skierClass => {
  const race = createRace({ skierClass, seed: 17, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 60, turning: 60, balance: 60, stamina: 60, strength: 60 }) })
  const host = document.createElement('div')
  const view = createScene(host, race, fullArt())
  const { course } = race
  const state = race.racers[0]!.state
  for (const [width, height] of [[1600, 900], [600, 500]]) {
    Object.defineProperties(host, {
      clientWidth: { configurable: true, value: width }, clientHeight: { configurable: true, value: height },
    })
    view.resize()
    for (let s = 0; s <= course.length; s += 17) {
      const x = course.center(s)
      Object.assign(state, { s, x, y: course.height(s, x), speed: 30, edge: .6 })
      view.draw(race, race, 1, 1)
      const [scene, camera] = render.mock.lastCall!
      scene.updateMatrixWorld()
      const p = camera.position
      expect(p.y).toBeGreaterThan(course.height(-p.z, p.x) + 1)
      expect(p.y).toBeGreaterThan(state.y)
      expect(camera.rotation.x).toBeLessThan(0)
      expect(camera.fov).toBeLessThan(110)
      const horizon = new T.Vector3(p.x, p.y, p.z - 500).project(camera)
      expect(horizon.y).toBeGreaterThan(0)
      expect(horizon.y).toBeLessThan(1)
      const root = scene.getObjectByName('skier-0')!
      const skier = root.position.clone().project(camera)
      expect(Math.abs(skier.x)).toBeLessThan(.5)
      expect(Math.abs((1 - skier.y) / 2 - VIEW.feet)).toBeLessThan(.02)
      const { ds, dx } = course.surface(s, x)
      const up = new T.Vector3(0, 1, 0).applyQuaternion(root.quaternion)
      expect(up.dot(new T.Vector3(-dx, 1, ds).normalize())).toBeCloseTo(1)
    }
  }
  view.dispose()
})

it('keeps an airborne skier above the shadow and the valley at a fixed elevation', () => {
  const race = createRace({ skierClass: 'master', seed: 2, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 90, turning: 90, balance: 90, stamina: 90, strength: 90 }) })
  const view = createScene(document.createElement('div'), race)
  const { course } = race
  const state = race.racers[0]!.state
  const floor = course.height(course.length, course.center(course.length)) - MOUNTAIN.valleyDepth
  for (const s of [170, 2000]) {
    const x = course.center(s)
    const y = course.height(s, x)
    Object.assign(state, { s, x, y: y + 1.5, vs: 28, vy: -8, airborne: true })
    view.draw(race, race, 1, 1)
    const [scene] = render.mock.lastCall!
    expect(scene.getObjectByName('valley')!.position.y).toBeCloseTo(floor)
    expect(scene.getObjectByName('skier-0')!.position.y).toBeCloseTo(y + 1.5)
    const shadow = scene.getObjectByName('shadow-0')!
    expect(shadow.position.y).toBeGreaterThan(y)
    expect(shadow.position.y).toBeLessThan(y + .05)
  }
  view.dispose()
})

it('tumbles around the hips, lies prone and pushes up without rolling the chase camera', () => {
  const race = createRace({ skierClass: 'beginner', seed: 5, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 10, turning: 10, balance: 10, stamina: 10, strength: 10 }) })
  const view = createScene(document.createElement('div'), race)
  const state = race.racers[0]!.state
  const draw = (time: number) => {
    state.fall = { time, duration: 2, source: 'skier' }
    view.draw(race, race, 1, 1 / 60)
    const [scene, camera] = render.mock.lastCall!
    expect(camera.rotation.z).toBeCloseTo(0)
    return scene.getObjectByName('hips')!
  }
  expect(draw(.35).rotation.x).toBeLessThan(-Math.PI)
  expect(draw(1).position.y).toBeCloseTo(FIGURE.prone)
  expect(Math.cos(draw(1).rotation.x)).toBeCloseTo(0)
  expect(draw(1.8).position.y).toBeGreaterThan(FIGURE.prone)
  state.fall = null
  state.protection = 2
  view.draw(race, race, 1, 1 / 60)
  const [scene] = render.mock.lastCall!
  expect(scene.getObjectByName('hips')!.rotation.x).toBeCloseTo(0)
  const shadow = scene.getObjectByName('shadow-0') as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  const faded = shadow.material.opacity
  state.protection = 0
  view.draw(race, race, 1, 1 / 60)
  expect(shadow.material.opacity).toBeGreaterThan(faded)
  view.dispose()
})

it.each(SKIER_CLASSES)('looks down on the next 250 m and sees the next flags on %s', skierClass => {
  const { slope, speed } = CLASSES[skierClass]
  const point = new T.Vector3()
  let depression = Infinity, clearance = Infinity, skyGap = Infinity
  let stations = 0, walls = 0, long = 0, far = 0, remaining = 0
  let minHorizon = 1, maxHorizon = 0, minLine = 1, maxLine = 0, minAngle = 90, ratio = 1
  for (const seed of [3, 17, 38]) {
    const race = createRace({ skierClass, seed, playerName: 'Ada',
      playerProfile: getControlProfile({ speed: 60, turning: 60, balance: 60, stamina: 60, strength: 60 }) })
    const { course } = race
    const host = document.createElement('div')
    Object.defineProperties(host, { clientWidth: { value: 1600 }, clientHeight: { value: 900 } })
    const view = createScene(host, race)
    view.resize()
    const state = race.racers[0]!.state
    let pitch = 0
    for (let s = 0; s <= course.length; s += 5) {
      const x = racingLine(course, s)
      Object.assign(state, { x, s, y: course.height(s, x), speed, edge: .75 })
      view.draw(race, race, 1, 1)
      const camera = render.mock.lastCall![1]
      camera.updateMatrixWorld()
      const eye = camera.position
      if (s && Math.abs(pitch - camera.rotation.x) > T.MathUtils.degToRad(.3)) throw Error('Pitch jerk at ' + s)
      pitch = camera.rotation.x
      const up = new T.Vector3(0, 1, 0).transformDirection(camera.matrixWorldInverse)
      const scale = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
      const offsetY = camera.projectionMatrix.elements[9]
      const horizon = (1 + offsetY - up.z / scale / up.y) / 2
      minHorizon = Math.min(minHorizon, horizon)
      maxHorizon = Math.max(maxHorizon, horizon)
      const dx = course.center(s + 60) - course.center(s)
      const drop = course.elevation(s) - course.elevation(s + 60)
      const angle = Math.atan2(drop, Math.hypot(dx, 60))
      minAngle = Math.min(minAngle, T.MathUtils.radToDeg(angle))
      point.set(dx, -drop, -60).add(eye).project(camera)
      minLine = Math.min(minLine, (1 - point.y) / 2)
      maxLine = Math.max(maxLine, (1 - point.y) / 2)

      function visible(d: number, offset: number) {
        const x = course.center(s + d) + offset
        const y = course.height(s + d, x)
        point.set(x, y, -s - d).project(camera)
        if (Math.max(Math.abs(point.x), Math.abs(point.y)) >= 1) return false
        const span = s + d + eye.z
        for (let i = 1; i < span; i++) {
          const snow = course.height(i - eye.z, eye.x + (x - eye.x) * i / span)
          if (snow > eye.y + (y - eye.y) * i / span) return false
        }
        return true
      }
      stations++
      if ([-1, 1].every(side => [100, 125, 150].some(d => visible(d, side * MOUNTAIN.width)))) walls++
      if (s + 250 <= course.length) {
        remaining++
        if (visible(250, 0)) long++
        if (visible(Math.min(400, course.length - s), 0)) far++
      }
      for (let d = 1; d <= Math.max(250, Math.min(400, course.length - s)); d++) {
        const mid = course.center(s + d)
        for (const offset of [-course.halfWidth, 0, course.halfWidth]) {
          const a = mid + offset, y = course.height(s + d, a)
          if (!offset) {
            const grade = (eye.y - y) / Math.hypot(a - eye.x, s + d + eye.z)
            depression = Math.min(depression, grade)
            ratio = Math.min(ratio, Math.atan(grade) / angle)
          }
          point.set(a, y, -s - d).project(camera)
          // A horizontal ray is perpendicular to world up, even with camera roll.
          const horizon = (up.z / scale - up.x * point.x * camera.aspect) / up.y - offsetY
          skyGap = Math.min(skyGap, horizon - point.y)
        }
      }
      const gate = course.gates.find(g => g.s > s) ?? { s: course.length, x: course.center(course.length), width: 0 }
      for (const side of [-1, 1]) {
        const pole = gate.x + side * (gate.width + MOUNTAIN.gatePole) / 2
        const y = course.height(gate.s, pole)
        point.set(pole, y, -gate.s).project(camera)
        if (Math.max(Math.abs(point.x), Math.abs(point.y)) >= 1) throw Error('Off screen at ' + s)
        const span = gate.s + eye.z
        for (let d = .5; d <= span - .5; d += .5) {
          const snow = course.height(d - eye.z, eye.x + (pole - eye.x) * d / span)
          clearance = Math.min(clearance, eye.y + (y - eye.y) * d / span - snow)
        }
      }
    }
    view.dispose()
    render.mockClear()
  }
  console.log(skierClass, { minHorizon, maxHorizon, minLine, maxLine, minAngle, ratio,
    walls: walls / stations, long: long / remaining, far: far / remaining, depression: T.MathUtils.radToDeg(Math.atan(depression)), clearance, skyGap })
  expect(minHorizon).toBeGreaterThanOrEqual(.12)
  expect(maxHorizon).toBeLessThanOrEqual(.2)
  expect(minAngle).toBeGreaterThanOrEqual(slope >= 24 ? 20 : 12)
  expect(minLine).toBeGreaterThanOrEqual(.35)
  expect(maxLine).toBeLessThanOrEqual(.45)
  expect(ratio).toBeGreaterThanOrEqual(.75)
  expect(walls / stations).toBeGreaterThanOrEqual(.8)
  expect(long / remaining).toBeGreaterThanOrEqual(.7)
  expect(depression).toBeGreaterThanOrEqual(Math.tan(T.MathUtils.degToRad(slope / 2)))
  expect(skyGap).toBeGreaterThan(0)
  expect(clearance).toBeGreaterThan(0)
})

it('marks only the player on the snow normal, leaves the tracks open and fades on a fall', () => {
  const race = createRace({ skierClass: 'beginner', seed: 8, playerName: 'Sue',
    playerProfile: getControlProfile({ speed: 40, turning: 40, balance: 40, strength: 40, stamina: 40 }) })
  const view = createScene(document.createElement('div'), race)
  const state = race.racers[0]!.state
  view.draw(race, race, 1, 1)
  const [scene] = render.mock.lastCall!
  const markers = scene.getObjectsByProperty('name', 'player-marker')
  expect(markers).toHaveLength(1)
  const marker = markers[0] as T.Mesh<T.RingGeometry, T.MeshBasicMaterial>
  expect(marker.parent?.name).toBe('shadow-0')
  const { ds, dx } = race.course.surface(state.s, state.x)
  expect(marker.getWorldDirection(new T.Vector3()).dot(new T.Vector3(-dx, 1, ds).normalize())).toBeCloseTo(1)
  expect(marker.material.depthWrite).toBe(false)
  const colors = marker.geometry.getAttribute('color'), pos = marker.geometry.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i)) < .25) expect(colors.getW(i)).toBe(0)
  }
  expect(marker.material.opacity).toBeGreaterThan(.5)
  state.fall = { time: 1, duration: 2, source: 'skier' }
  view.draw(race, race, 1, 1)
  expect(marker.material.opacity).toBe(0)
  view.dispose()
})
