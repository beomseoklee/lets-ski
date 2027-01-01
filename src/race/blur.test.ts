import { afterEach, expect, it, vi } from 'vitest'
import * as T from 'three'
import { getControlProfile, SKIER_CLASSES } from '../skier'
import { blurStrength } from './blur'
import { BLUR, CLASSES, STEP } from './config'
import { createRace } from './race'
import { createScene } from './scene'

vi.mock('three', async importOriginal => ({
  ...await importOriginal<typeof import('three')>(),
  WebGLRenderer: class { constructor() { return renderer } },
}))

function mockRenderer() {
  const domElement = document.createElement('canvas')
  let ratio = 1
  const gl = { FRAMEBUFFER: 1, FRAMEBUFFER_COMPLETE: 2, checkFramebufferStatus: vi.fn(() => 2) }
  return {
    domElement, gl, getContext: () => gl, debug: { onShaderError: vi.fn<() => void>() },
    setPixelRatio(value: number) { ratio = value },
    setSize(w: number, h: number) {
      domElement.width = w * ratio
      domElement.height = h * ratio
    },
    setRenderTarget: vi.fn<(target: T.WebGLRenderTarget | null) => void>(),
    render: vi.fn<(object: T.Object3D, camera: T.Camera) => void>(),
    dispose() {}, forceContextLoss() {},
  }
}

let renderer: ReturnType<typeof mockRenderer>
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function setup() {
  renderer = mockRenderer()
  const preference = { matches: false }
  vi.stubGlobal('matchMedia', () => preference)
  const race = createRace({ skierClass: 'beginner', seed: 12, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 10, turning: 10, balance: 10, strength: 10, stamina: 10 }) })
  const state = race.racers[0]!.state
  const gate = race.course.gates[0]!
  race.phase = 'racing'
  race.countdown = 0
  const speed = CLASSES.beginner.speed * 1.2
  Object.assign(state, { s: gate.s - 8, x: gate.x + 2, vx: 5, vs: speed, vy: -3, speed })
  Object.assign(race.racers[1]!.state, { s: state.s + 2, x: state.x - 3 })
  const host = document.createElement('div')
  const view = createScene(host, race)
  function draw(dt = 1, paused = false) {
    renderer.render.mockClear()
    view.draw(race, race, 1, dt, paused)
    const object = renderer.render.mock.lastCall![0]
    if (object instanceof T.Scene) return 0
    return (object as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms.strength!.value as number
  }
  return { race, state, preference, host, view, draw }
}

it.each(SKIER_CLASSES)('smoothsteps between class-relative speeds for %s', level => {
  const speed = CLASSES[level].speed
  for (const [ratio, fraction] of [[0, 0], [.7, 0], [.8, .15625], [.9, .5], [1, .84375], [1.1, 1], [2, 1]] as const)
    expect(blurStrength(speed * ratio, level)).toBeCloseTo(BLUR.strength * fraction, 8)
  expect(BLUR.strength).toBeGreaterThan(0)
})

it.each(['brake', 'fall', 'coast'])('fades in, then fades out on %s and stops using the target', reason => {
  const { draw, state, view } = setup()
  expect(draw(.2)).toBeCloseTo(BLUR.strength / 2, 6)
  expect(draw(.2)).toBeCloseTo(BLUR.strength, 6)
  if (reason === 'brake') state.lastInput.brake = true
  if (reason === 'fall') state.fall = { source: 'skier', duration: 2, time: 0 }
  if (reason === 'coast') state.speed = 0
  const partial = draw(.15)
  expect(partial).toBeGreaterThan(0)
  expect(partial).toBeLessThan(BLUR.strength)
  if (reason === 'coast') expect(draw(.15)).toBeGreaterThan(0)
  expect(draw(.15)).toBe(0)
  renderer.setRenderTarget.mockClear()
  expect(draw()).toBe(0)
  expect(renderer.setRenderTarget).not.toHaveBeenCalled()
  expect(renderer.render).toHaveBeenCalledOnce()
  view.dispose()
})

it('renders directly during countdown, pause, reduced motion, finish and results', () => {
  const { race, state, draw, preference, view } = setup()
  race.phase = 'countdown'
  expect(draw()).toBe(0)
  race.phase = 'racing'
  const s = state.s
  state.s = 0
  expect(draw()).toBe(0)
  state.s = s
  preference.matches = true
  expect(draw()).toBe(0)
  expect(renderer.setRenderTarget).not.toHaveBeenCalled()
  preference.matches = false
  expect(draw()).toBe(BLUR.strength)
  expect(draw(0, true)).toBe(0)
  expect(draw(0, true)).toBe(0)
  expect(draw(STEP)).toBeGreaterThan(0)
  preference.matches = true
  expect(draw(STEP)).toBe(0)
  preference.matches = false
  expect(draw()).toBe(BLUR.strength)
  state.finishTime = 25
  expect(draw(STEP)).toBe(0)
  state.finishTime = null
  race.phase = 'finished'
  expect(draw()).toBe(0)
  view.dispose()
})

it('masks only the player meshes, and only in the blur target', () => {
  const { state, draw, view } = setup()
  const alphas: [boolean, T.BlendingDstFactor | null][] = []
  let blurring = false
  renderer.setRenderTarget.mockImplementation(target => { blurring = !!target })
  renderer.render.mockImplementation(object => {
    const body = object.getObjectByName('skier-0')?.getObjectByProperty('isMesh', true) as T.Mesh | undefined
    if (body) alphas.push([blurring, (body.material as T.Material).blendDstAlpha])
  })
  for (const protection of [0, 1, 0]) {
    state.protection = protection
    draw()
    const scene = renderer.render.mock.calls[0]![0]
    const parts = new Set(scene.getObjectByName('skier-0')!.getObjectsByProperty('isMesh', true))
    expect(parts.size).toBeGreaterThan(0)
    scene.traverse(child => {
      if (!(child instanceof T.Mesh)) return
      for (const material of [child.material].flat() as T.Material[]) {
        if (parts.has(child)) {
          expect(material).toMatchObject({
            transparent: protection > 0, blending: T.CustomBlending, blendEquation: T.AddEquation,
            blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor,
          })
        } else expect(material.blending).not.toBe(T.CustomBlending)
      }
    })
    // A cleared canvas alpha would let the page show through the skier.
    draw(0, true)
    expect(alphas.splice(0)).toEqual([[true, T.ZeroFactor], [false, T.OneFactor]])
  }
  view.dispose()
})

it('tracks the skier immediately and smooths the velocity path', () => {
  const { state, draw, view } = setup()
  draw()
  const [[scene, camera], [mesh]] = renderer.render.mock.calls as [[T.Scene, T.Camera], [T.Mesh<T.BufferGeometry, T.ShaderMaterial>]]
  scene.updateMatrixWorld()
  const uniforms = mesh.material.uniforms
  const focus: T.Vector2 = uniforms.focus!.value, path: T.Vector2 = uniforms.aim!.value
  const player = scene.getObjectByName('skier-0')!
  const centred = () => {
    scene.updateMatrixWorld()
    const { x, y } = player.position.clone().add(new T.Vector3(0, 1, 0)).project(camera)
    expect(focus.x).toBeCloseTo(x, 1)
    expect(focus.y).toBeCloseTo(y, 1)
  }
  centred()
  const aim = new T.Vector3(state.vx, state.vy, -state.vs).setLength(BLUR.look).add(player.position).project(camera)
  expect(path.x).toBeCloseTo(aim.x, 3)
  expect(path.y).toBeCloseTo(aim.y, 3)
  const before = path.x
  state.vx *= -1
  draw(STEP)
  expect(path.x).toBeLessThan(before)
  const during = path.x
  draw(1)
  expect(path.x).toBeLessThan(during)
  state.x += 4
  state.edge = 1
  draw(STEP)
  scene.updateMatrixWorld()
  expect(Math.abs(player.position.clone().project(camera).x)).toBeGreaterThan(.1)
  // No lag as the skier crosses the screen.
  centred()
  view.dispose()
})

it('matches the capped drawing buffer, reuses one MSAA target and releases the pass between races', () => {
  const { host, view, draw } = setup()
  Object.defineProperties(host, { clientWidth: { value: 640 }, clientHeight: { value: 360 } })
  vi.stubGlobal('devicePixelRatio', 3)
  view.resize()
  draw()
  const target = renderer.setRenderTarget.mock.calls[0]![0]!
  expect(target).toMatchObject({ width: 1280, height: 720, samples: 4, texture: { colorSpace: T.SRGBColorSpace } })
  expect(renderer.setRenderTarget.mock.lastCall![0]).toBeNull()
  expect(renderer.render).toHaveBeenCalledTimes(2)
  const mesh = renderer.render.mock.lastCall![0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  expect(mesh.geometry.getAttribute('position').count).toBe(3)
  expect(mesh.material.uniforms.source!.value).toBe(target.texture)
  vi.stubGlobal('devicePixelRatio', 1)
  view.resize()
  draw(0)
  expect(target.width).toBe(640)
  expect(target.height).toBe(360)
  expect(renderer.setRenderTarget.mock.calls[2]![0]).toBe(target)
  const freed = [target, mesh.material, mesh.geometry].map(resource => vi.spyOn(resource, 'dispose'))
  view.dispose()
  freed.forEach(spy => expect(spy).toHaveBeenCalledOnce())
  const second = setup()
  expect(second.draw()).toBe(BLUR.strength)
  expect(renderer.setRenderTarget.mock.calls[0]![0]).not.toBe(target)
  second.view.dispose()
})

it('lightens in two steps: a smaller picture, then no blur', () => {
  const { host, view, draw } = setup()
  Object.defineProperties(host, { clientWidth: { value: 600 }, clientHeight: { value: 300 } })
  vi.stubGlobal('devicePixelRatio', 3)
  view.resize()
  expect(renderer.domElement.width).toBe(1200)
  view.lighten!()
  expect(renderer.domElement.width).toBe(900)
  expect(draw()).toBe(BLUR.strength)
  view.lighten!()
  view.resize()
  expect(renderer.domElement.width).toBe(600)
  expect(draw()).toBe(0)
  view.dispose()
})

it('restores a sharp paused frame after context loss and stops listening on exit', () => {
  const { draw, view } = setup()
  expect(draw()).toBe(BLUR.strength)
  const target = renderer.setRenderTarget.mock.calls[0]![0]!
  const freed = vi.spyOn(target, 'dispose')
  draw(0, true)
  renderer.render.mockClear()
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'))
  expect(freed).toHaveBeenCalledOnce()
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'))
  expect(renderer.render).toHaveBeenCalledOnce()
  expect(renderer.render.mock.lastCall![0]).toBeInstanceOf(T.Scene)
  expect(draw()).toBe(0)
  view.dispose()
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'))
  expect(renderer.render).toHaveBeenCalledOnce()
  expect(freed).toHaveBeenCalledOnce()
})

it.each(['setup', 'framebuffer', 'shader', 'draw'])('falls back permanently after %s failure', failure => {
  const { draw, view } = setup()
  const previous = renderer.debug.onShaderError
  const fail = () => { throw Error('GPU failure') }
  if (failure === 'setup') renderer.setRenderTarget.mockImplementationOnce(fail)
  if (failure === 'framebuffer') renderer.gl.checkFramebufferStatus.mockReturnValueOnce(0)
  if (failure === 'shader' || failure === 'draw') {
    renderer.render.mockImplementationOnce(() => {})
    renderer.render.mockImplementationOnce(failure === 'draw' ? fail : () => renderer.debug.onShaderError())
  }
  expect(draw()).toBe(0)
  expect(renderer.debug.onShaderError).toBe(previous)
  expect(renderer.setRenderTarget.mock.lastCall![0]).toBeNull()
  renderer.setRenderTarget.mockClear()
  expect(draw()).toBe(0)
  expect(renderer.render).toHaveBeenCalledOnce()
  expect(renderer.setRenderTarget).not.toHaveBeenCalled()
  view.dispose()
})
