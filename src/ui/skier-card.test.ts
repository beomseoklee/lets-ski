import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buyEquipment, createSkierStore, DEFAULT_LOOK, LOOK_OPTIONS, newSkier, type Result } from '../skier'
import { renderSelect } from './select'
import { skierPicture } from './skier-card'

const store = createSkierStore(localStorage)
const wear = vi.fn(), dispose = vi.fn(), copy = vi.fn()
const arc = vi.fn(), clip = vi.fn(), stroke = vi.fn()
const still = vi.fn(() => document.createElement('canvas'))
const create = vi.fn(() => ({ wear, still, dispose }))
function ok<T>(result: Result<T>) {
  if (!result.ok) throw Error(result.message)
  return result
}
function select() {
  document.body.replaceChildren(renderSelect(store, vi.fn(), vi.fn(), vi.fn()))
}
async function tick() {
  await vi.dynamicImportSettled()
  vi.advanceTimersToNextFrame()
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  vi.stubGlobal('WebGL2RenderingContext', class {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: copy, arc, clip, stroke, beginPath: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn(),
  } as unknown as CanvasRenderingContext2D)
  vi.doMock('./skier-renderer', () => ({ createSkierRenderer: create }))
})
afterEach(() => {
  document.body.replaceChildren()
  localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.doUnmock('./skier-renderer')
})

it('draws five different skiers one per frame and paints cache hits immediately', async () => {
  const skiers = (['skin-1', 'skin-2', 'skin-3', 'skin-4', 'skin-5'] as const).map((skin, i) => {
    const saved = ok(store.create('Sue' + i, { ...DEFAULT_LOOK, skin })).skier
    return i ? saved : ok(store.update(saved.id, s => buyEquipment({ ...s, money: 500 }, 'boots-2'))).skier
  })
  select()
  expect(document.querySelector('.slot img')).toBeNull()
  expect(document.querySelectorAll('.slot > skier-picture[aria-hidden=true] + small')).toHaveLength(5)
  for (const skier of skiers) {
    expect(dispose).not.toHaveBeenCalled()
    await tick()
    expect(wear.mock.calls.slice(-2)[0]).toEqual([skier.equipped, undefined, skier.look])
    expect(wear).toHaveBeenLastCalledWith(skier.equipped, 'face', skier.look)
  }
  expect(create).toHaveBeenCalledOnce()
  expect(dispose).toHaveBeenCalledOnce()
  expect(arc).toHaveBeenCalledWith(463, 190, 125, 0, 2 * Math.PI)
  expect(clip).toHaveBeenCalledTimes(5)
  expect(stroke).toHaveBeenCalledTimes(5)
  copy.mockClear()
  select()
  expect(copy).toHaveBeenCalledTimes(5)
  await tick()
  expect(create).toHaveBeenCalledOnce()
})

it('redraws changed looks, gear and imported replacements', async () => {
  const saved = ok(store.create('Jo', { ...DEFAULT_LOOK, hair: 'hair-bob' })).skier
  const file = ok(store.exportAll()).text
  ok(store.save({ ...saved, look: { ...saved.look, hair: 'hair-curly' } }))
  select()
  await tick()
  const look = { ...saved.look, hair: 'hair-long' } as const
  ok(store.save({ ...saved, look }))
  select()
  await tick()
  expect(wear).toHaveBeenLastCalledWith(saved.equipped, 'face', look)
  const changed = ok(store.update(saved.id, s => buyEquipment({ ...s, money: 500 }, 'boots-2'))).skier
  select()
  await tick()
  expect(wear).toHaveBeenLastCalledWith(changed.equipped, 'face', look)
  ok(store.importSkiers(ok(store.previewImport(file)).plan, true))
  select()
  await tick()
  expect(wear).toHaveBeenLastCalledWith(saved.equipped, 'face', saved.look)
  expect(still).toHaveBeenCalledTimes(8)
})

it('skips disconnected cards and coalesces matching looks on return', async () => {
  const first = newSkier('a', 'A', 0, { ...DEFAULT_LOOK, eyes: 'eyes-wide' })
  const next = newSkier('b', 'B', 0, { ...DEFAULT_LOOK, eyes: 'eyes-relaxed' })
  const cards = [first, next, { ...next, id: 'c', name: 'C' }].map(skierPicture)
  document.body.replaceChildren(...cards)
  await tick()
  document.body.replaceChildren()
  expect(dispose).toHaveBeenCalledOnce()
  await tick()
  expect(wear).toHaveBeenCalledTimes(2)
  document.body.replaceChildren(...cards)
  await tick()
  expect(still).toHaveBeenCalledTimes(4)
  expect(document.querySelectorAll('canvas')).toHaveLength(3)
  expect(dispose).toHaveBeenCalledTimes(2)
})

it('releases the paused renderer and finishes pending work on the next frame', async () => {
  const a = newSkier('a', 'A', 0, { ...DEFAULT_LOOK, hair: 'hair-none' })
  const b = newSkier('b', 'B', 0, { ...DEFAULT_LOOK, hair: 'hair-ponytail' })
  document.body.replaceChildren(skierPicture(a), skierPicture(b))
  await tick()
  document.dispatchEvent(new Event('visibilitychange'))
  expect(dispose).toHaveBeenCalledOnce()
  await tick()
  expect(wear).toHaveBeenLastCalledWith(b.equipped, 'face', b.look)
  expect(dispose).toHaveBeenCalledTimes(2)
})

const faults = ['missing', 'import', 'constructor', 'draw', 'portrait', 'copy']
it.each(faults)('falls back for the queue on %s failure and retries', async fault => {
  const fail = () => { throw Error(fault) }
  if (fault === 'missing') vi.stubGlobal('WebGL2RenderingContext', undefined)
  if (fault === 'import') vi.doMock('./skier-renderer', fail)
  if (fault === 'constructor') create.mockImplementationOnce(fail)
  if (fault === 'draw') still.mockImplementationOnce(fail)
  if (fault === 'portrait') still.mockReturnValueOnce(document.createElement('canvas')).mockImplementationOnce(fail)
  if (fault === 'copy') copy.mockImplementationOnce(fail)
  const skin = LOOK_OPTIONS.skin[faults.indexOf(fault)]!.id
  const skier = newSkier('s', 'Sue', 0, { ...DEFAULT_LOOK, skin, mouth: 'mouth-grin' })
  const cards = [skierPicture(skier), skierPicture(skier)]
  document.body.replaceChildren(...cards)
  await tick()
  expect(document.querySelectorAll('img[src$="skiers/player.png"]')).toHaveLength(2)
  if (fault === 'draw' || fault === 'portrait' || fault === 'copy') expect(dispose).toHaveBeenCalledOnce()
  vi.stubGlobal('WebGL2RenderingContext', class {})
  vi.doMock('./skier-renderer', () => ({ createSkierRenderer: create }))
  document.body.replaceChildren(...cards)
  await tick()
  expect(document.querySelectorAll('canvas')).toHaveLength(2)
})
