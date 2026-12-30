import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buyEquipment, createSkierStore, EQUIPMENT } from '../skier'
import { skierView } from './skier-view'
import { createSkierRenderer } from './skier-renderer'

vi.mock('./skier-renderer', () => ({ createSkierRenderer: vi.fn() }))
const factory = vi.mocked(createSkierRenderer)
const frames = new Map<number, FrameRequestCallback>()
let serial = 0
const store = createSkierStore(localStorage)

function setup() {
  const saved = store.create('Sue')
  if (!saved.ok) throw Error(saved.message)
  const ctx = { store, skier: saved.skier }
  const view = skierView(ctx)
  document.body.replaceChildren(view.element)
  return { ...view, ctx }
}
beforeEach(() => {
  vi.stubGlobal('WebGL2RenderingContext', class {})
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++serial, cb); return serial })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  factory.mockImplementation(() => ({ draw: vi.fn(), still: vi.fn(), wear: vi.fn(), dispose: vi.fn() }))
})
afterEach(() => {
  document.body.replaceChildren()
  expect(frames.size).toBe(0)
  localStorage.clear()
  factory.mockReset()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('shows only the background until ready and falls back on WebGL loss', async () => {
  const { element } = setup()
  expect(element.getAttribute('role')).toBe('img')
  expect(element.getAttribute('aria-label')).toBe('Sue, Starter skis, Starter boots, Starter poles, Starter suit, Starter helmet')
  expect(element.querySelector('img')).toBeNull()
  expect(element.classList.contains('ready')).toBe(false)
  await vi.dynamicImportSettled()
  expect(element.classList.contains('ready')).toBe(true)
  element.querySelector('canvas')!.dispatchEvent(new Event('webglcontextlost'))
  expect(element.classList.contains('ready')).toBe(false)
  expect(element.querySelector('img')).toBeTruthy()
  expect(factory.mock.results[0]!.value.dispose).toHaveBeenCalledOnce()
})

it('keeps the fallback without WebGL and when starting the renderer throws', async () => {
  vi.stubGlobal('WebGL2RenderingContext', undefined)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  expect(setup().element.querySelector('img')).toBeTruthy()
  hidden.mockReturnValue(false)
  await vi.dynamicImportSettled()
  expect(factory).not.toHaveBeenCalled()
  vi.stubGlobal('WebGL2RenderingContext', class {})
  factory.mockImplementationOnce(() => { throw Error('No context') })
  const { element } = setup()
  await vi.dynamicImportSettled()
  expect(factory).toHaveBeenCalledOnce()
  expect(element.querySelector('canvas')).toBeNull()
  expect(element.querySelector('img')).toBeTruthy()
  expect(element.classList.contains('ready')).toBe(false)
})

it('releases every view, even while loading, and only subscribes while connected', async () => {
  const subscribe = store.subscribe
  const stops = vi.fn()
  vi.spyOn(store, 'subscribe').mockImplementation(listener => {
    const unsubscribe = subscribe(listener)
    return () => { stops(); unsubscribe() }
  })
  const { ctx, element } = setup()
  element.remove()
  await vi.dynamicImportSettled()
  expect(factory).not.toHaveBeenCalled()
  for (let i = 0; i < 12; i++) {
    document.body.replaceChildren(skierView(ctx).element)
    expect(stops).toHaveBeenCalledTimes(i + 1)
    await vi.dynamicImportSettled()
    expect(frames.size).toBe(1)
  }
  document.body.replaceChildren()
  expect(stops).toHaveBeenCalledTimes(13)
  expect(factory).toHaveBeenCalledTimes(12)
  for (const result of factory.mock.results) expect(result.value.dispose).toHaveBeenCalledOnce()
})

it('previews and follows saved gear in the same renderer and turns manually with reduced motion', async () => {
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }))
  const { ctx, element, preview } = setup()
  await vi.dynamicImportSettled()
  const { draw, wear } = factory.mock.results[0]!.value
  expect(frames.size).toBe(0)
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
  expect(draw.mock.lastCall[0]).toBeLessThan(0)
  preview(EQUIPMENT.find(item => item.id === 'helmet-4'))
  expect(wear).toHaveBeenLastCalledWith({ ...ctx.skier.equipped, helmet: 'helmet-4' }, 'helmet', ctx.skier.look)
  preview()
  expect(wear).toHaveBeenLastCalledWith(ctx.skier.equipped, undefined, ctx.skier.look)
  const save = store.update(ctx.skier.id, s => buyEquipment({ ...s, money: 400 }, 'boots-2'))
  expect(save.ok).toBe(true)
  expect(wear).toHaveBeenLastCalledWith({ ...ctx.skier.equipped, boots: 'boots-2' }, 'boots', ctx.skier.look)
  expect(element.getAttribute('aria-label')).toContain('Sport boots')
  expect(factory).toHaveBeenCalledOnce()
})

it('defers loading off screen and stops the loop off screen or while hidden', async () => {
  let show!: (visible: boolean) => void
  const disconnect = vi.fn()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      show = isIntersecting => cb([{ isIntersecting }])
    }
    observe() {}
    disconnect = disconnect
  })
  const { element } = setup()
  await vi.dynamicImportSettled()
  expect(factory).not.toHaveBeenCalled()
  show(true)
  await vi.dynamicImportSettled()
  expect(frames.size).toBe(1)
  show(false)
  expect(frames.size).toBe(0)
  show(true)
  expect(frames.size).toBe(1)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(frames.size).toBe(0)
  element.remove()
  expect(disconnect).toHaveBeenCalledOnce()
})

it('shows a lineup without spinning and hides it when 3D fails', async () => {
  const { ctx } = setup()
  const look = { ...ctx.skier.look, hair: 'hair-long' } as const
  const view = skierView(ctx, undefined, [{ id: 4, name: 'Kim', look }, { id: 0, name: 'Sue' }])
  document.body.replaceChildren(view.element)
  await vi.dynamicImportSettled()
  expect(factory).toHaveBeenLastCalledWith(expect.anything(), [4, 0], [look, undefined])
  expect(view.element.getAttribute('aria-label')).toBe('Kim, Sue')
  expect(view.element.querySelector('img')).toBeNull()
  expect(frames.size).toBe(0)
  expect(view.element.hidden).toBe(false)
  view.element.querySelector('canvas')!.dispatchEvent(new Event('webglcontextlost'))
  expect(view.element.hidden).toBe(true)
})

it.each(['mouse', 'touch'])('turns with the %s, holds still while dragging and resumes on release', async pointerType => {
  const { element } = setup()
  await vi.dynamicImportSettled()
  Object.defineProperty(element, 'clientWidth', { value: 200 })
  element.setPointerCapture = vi.fn()
  const { draw } = factory.mock.results[0]!.value
  const send = (type: string, clientX = 0) => {
    element.dispatchEvent(new PointerEvent(type, { clientX, pointerId: 1, pointerType, cancelable: true }))
    return draw.mock.lastCall[0]
  }
  const tick = (now: number) => {
    const [[id, frame]] = [...frames] as [[number, FrameRequestCallback]]
    frames.delete(id)
    frame(now)
    return draw.mock.lastCall[0]
  }
  tick(0)
  expect(tick(100)).toBeGreaterThan(0)
  send('pointerdown', 100)
  expect(element.setPointerCapture).toHaveBeenCalledWith(1)
  // The renderer moves the near side right on a positive turn.
  expect(send('pointermove', 150)).toBeCloseTo(Math.PI / 4)
  expect(tick(200)).toBe(0)
  expect(send('pointermove', 100)).toBeCloseTo(-Math.PI / 4)
  send('lostpointercapture')
  const calls = draw.mock.calls.length
  send('pointermove', 180)
  expect(draw).toHaveBeenCalledTimes(calls)
  expect(tick(300)).toBeGreaterThan(0)
})

it('follows saved looks and keeps a bare or helmeted draft in one renderer', async () => {
  const { ctx, previewLook, element } = setup()
  await vi.dynamicImportSettled()
  const { wear, dispose } = factory.mock.results[0]!.value
  const look = { ...ctx.skier.look, hair: 'hair-bob' } as const
  expect(store.save({ ...ctx.skier, look }).ok).toBe(true)
  expect(wear).toHaveBeenLastCalledWith(ctx.skier.equipped, undefined, look)
  previewLook(look, false, 'Bob')
  expect(wear).toHaveBeenLastCalledWith(ctx.skier.equipped, 'face', look)
  previewLook(look, true, 'Bob with helmet')
  expect(wear).toHaveBeenLastCalledWith(ctx.skier.equipped, 'helmet', look)
  expect(factory).toHaveBeenCalledOnce()
  element.remove()
  expect(dispose).toHaveBeenCalledOnce()
})

it('removes the fallback when a later draw succeeds', async () => {
  factory.mockImplementationOnce(() => ({
    draw() { throw Error('draw') }, still: vi.fn(), wear: vi.fn(), dispose: vi.fn(),
  }))
  const { element } = setup()
  await vi.dynamicImportSettled()
  expect(element.querySelector('img')?.src).toContain('skiers/player.png')
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.dynamicImportSettled()
  expect(element.querySelector('img')).toBeNull()
  expect(element.classList.contains('ready')).toBe(true)
})
