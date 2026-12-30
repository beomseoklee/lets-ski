import { SHOWCASE } from '../race/config'
import { DEFAULT_LOOK } from '../skier/look'
import * as T from 'three'
import { expect, it, vi } from 'vitest'
import { createSkierRenderer } from './skier-renderer'

const render = vi.fn<(scene: T.Scene, camera: T.OrthographicCamera) => void>()
const release = vi.fn(), lose = vi.fn(), size = vi.fn()
vi.mock('three', async original => ({
  ...await original<typeof import('three')>(),
  WebGLRenderer: class {
    setSize = size
    render = render
    dispose = release
    forceContextLoss = lose
  },
}))

it('reuses geometry across changes, caps resolution and releases all displayed variants and the context', () => {
  const canvas = document.createElement('canvas')
  Object.defineProperties(canvas, { clientWidth: { value: 250 }, clientHeight: { value: 300 } })
  vi.stubGlobal('devicePixelRatio', 3)
  const view = createSkierRenderer(canvas)
  const resources = new Set<T.BufferGeometry | T.Material>()
  const disposed = vi.fn()
  function show(helmet: string) {
    view.wear({ helmet, skis: 'skis-1', boots: 'boots-2', poles: 'poles-3', suit: 'suit-4' }, 'helmet')
    view.draw(.2)
    const [scene, camera] = render.mock.lastCall!
    expect(camera.top - camera.bottom).toBeLessThan(1)
    scene.traverse(o => {
      if (!(o instanceof T.Mesh)) return
      for (const resource of [o.geometry, o.material]) {
        resources.add(resource)
        resource.addEventListener('dispose', disposed)
      }
    })
    return (scene.getObjectByName('helmet') as T.Mesh).geometry
  }
  const pro = show('helmet-3')
  expect(size).toHaveBeenCalledWith(500, 600, false)
  expect(show('helmet-1')).not.toBe(pro)
  expect(show('helmet-3')).toBe(pro)
  view.dispose()
  expect(disposed).toHaveBeenCalledTimes(resources.size)
  expect(release).toHaveBeenCalledOnce()
  expect(lose).toHaveBeenCalledOnce()
  vi.unstubAllGlobals()
})

it('stands the player and a rival side by side, both facing the camera at the same size', () => {
  const canvas = document.createElement('canvas')
  Object.defineProperties(canvas, { clientWidth: { value: 400 }, clientHeight: { value: 200 } })
  const view = createSkierRenderer(canvas, [3, 0])
  view.wear({ helmet: 'helmet-1', skis: 'skis-1', boots: 'boots-1', poles: 'poles-1', suit: 'suit-1' })
  view.draw(0)
  const [scene, camera] = render.mock.lastCall!
  scene.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  const helmets: T.Object3D[] = []
  scene.traverse(o => { if (o.name === 'helmet') helmets.push(o) })
  const [rival, player] = helmets.map(o => o.getWorldPosition(new T.Vector3()).project(camera))
  expect(rival!.x).toBeLessThan(-.3)
  expect(player!.x).toBeGreaterThan(.3)
  expect(rival!.y).toBeCloseTo(player!.y)
  for (const { x, y } of [rival!, player!]) expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(1)
  // Skiers face -z, towards the camera.
  for (const o of helmets) expect(new T.Vector3(0, 0, -1).applyQuaternion(o.getWorldQuaternion(new T.Quaternion())).z).toBeLessThan(-.7)
  view.dispose()
})

it('moves the side facing the viewer right on a positive turn and left on a negative one', () => {
  const canvas = document.createElement('canvas')
  Object.defineProperties(canvas, { clientWidth: { value: 200 }, clientHeight: { value: 300 } })
  const view = createSkierRenderer(canvas)
  view.wear({ helmet: 'helmet-1', skis: 'skis-1', boots: 'boots-1', poles: 'poles-1', suit: 'suit-1' })
  view.draw(0)
  const [scene, camera] = render.mock.lastCall!
  scene.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  const root = scene.getObjectByName('helmet')!.parent!
  const near = root.worldToLocal(new T.Vector3(0, 1, -.3))
  const across = (turn: number) => {
    view.draw(turn)
    scene.updateMatrixWorld(true)
    return root.localToWorld(near.clone()).project(camera).x
  }
  expect(across(0)).toBeCloseTo(0)
  expect(across(.4)).toBeGreaterThan(.05)
  expect(across(-.8)).toBeLessThan(-.05)
  view.dispose()
})

it('shows the player bare only for face focus and keeps the supplied rival face by lineup index', () => {
  const canvas = document.createElement('canvas')
  Object.defineProperties(canvas, { clientWidth: { value: 400 }, clientHeight: { value: 250 } })
  const view = createSkierRenderer(canvas, [6, 0], [{ ...DEFAULT_LOOK, skin: 'skin-6' }, undefined])
  const ids = { helmet: 'helmet-4', skis: 'skis-2', boots: 'boots-1', poles: 'poles-1', suit: 'suit-1' }
  for (const focus of ['face', 'helmet', undefined] as const) {
    view.wear(ids, focus, { ...DEFAULT_LOOK, skin: 'skin-1' })
    view.draw(0)
    const [scene, camera] = render.mock.lastCall!
    expect(scene.getObjectsByProperty('name', 'helmet')).toHaveLength(focus === 'face' ? 0 : 2)
    const colors = scene.getObjectsByProperty('name', 'head').map(head =>
      new T.Color().fromBufferAttribute((head as T.Mesh).geometry.getAttribute('color'), 2 * 16 * 4).getHex())
    expect(colors).toEqual([0x54301f, 0xffdfca])
    if (focus === 'face') expect(camera.top).toBeLessThan(.23)
  }
  view.dispose()
})

it('preserves a face turn across edits and helmet toggles and resets on shop changes', () => {
  const canvas = document.createElement('canvas')
  Object.defineProperties(canvas, { clientWidth: { value: 300 }, clientHeight: { value: 300 } })
  const view = createSkierRenderer(canvas)
  const ids = { helmet: 'helmet-1', skis: 'skis-2', boots: 'boots-1', poles: 'poles-1', suit: 'suit-1' }
  function show(slot: 'face' | 'helmet' | 'boots', turn = 0) {
    view.wear(ids, slot, { ...DEFAULT_LOOK, skin: turn ? 'skin-1' : 'skin-2' })
    view.draw(turn)
    return render.mock.lastCall![0].getObjectByName('hips')!.parent!.rotation.y
  }
  const turned = show('face', .76)
  expect(show('face')).toBe(turned)
  expect(show('helmet')).toBe(turned)
  expect(show('face')).toBe(turned)
  ids.helmet = 'helmet-3'
  expect(show('helmet')).toBe(SHOWCASE.helmet.angle)
  expect(show('boots')).toBe(SHOWCASE.boots.angle)
  view.dispose()
})
