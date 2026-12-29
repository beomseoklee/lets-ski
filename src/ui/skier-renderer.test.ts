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
