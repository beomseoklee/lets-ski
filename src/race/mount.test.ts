import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSkierStore } from '../skier'
import { renderCompete } from '../ui/compete'
import { TIME_LIMIT } from './config'
import { mountRace } from './mount'
import type { Race } from './types'

const frames = new Map<number, FrameRequestCallback>()
let serial = 0
let now = 0
function tick(count = 1) {
  while (count--) {
    now += 100
    for (const [id, callback] of [...frames]) {
      frames.delete(id)
      callback(now)
    }
  }
}
const disconnect = vi.fn()
beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.set(++serial, fn)
    return serial
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect = disconnect })
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
})
afterEach(() => {
  document.body.replaceChildren()
  tick()
  expect(frames.size).toBe(0)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  disconnect.mockClear()
})

function setup() {
  const store = createSkierStore(localStorage)
  const saved = store.create('Ada')
  if (!saved.ok) throw Error(saved.message)
  const record = vi.spyOn(store, 'recordRaceResult')
  const host = document.createElement('div')
  document.body.append(host)
  const scene = { resize: vi.fn(), dispose: vi.fn(), draw: vi.fn() }
  const options = { store, skierId: saved.skier.id, skierClass: 'beginner' as const,
    onExit: vi.fn(), onRaceAgain: vi.fn() }
  function start(result?: 'winner' | 'last' | 'dnf') {
    return mountRace(host, options, (_, race) => {
      if (result) {
        race.phase = 'racing'
        const state = race.racers[0]!.state
        if (result === 'dnf') state.elapsed = TIME_LIMIT - .01
        else Object.assign(state, { elapsed: result === 'last' ? 210 : 30, s: race.course.length - .01, speed: 12 })
      }
      return scene
    })
  }
  const control = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label)!
  return { start, host, scene, record, options, control, skier: saved.skier }
}

it('disables locked cards and ignores a late import after navigation', async () => {
  const { host, options, skier } = setup()
  const screen = renderCompete({ store: options.store, skier, go: vi.fn(), commit: vi.fn() })
  host.append(screen)
  expect(screen.querySelectorAll('button:disabled')).toHaveLength(4)
  expect(screen.querySelector('h2')?.tabIndex).toBe(-1)
  screen.querySelector('button')!.click()
  screen.remove()
  await vi.dynamicImportSettled()
  expect(screen.textContent).toContain('Loading')
  expect(frames.size).toBe(0)
})

it.each(['winner', 'last', 'dnf'] as const)('records exactly once for a %s, including zero rewards', result => {
  const { start, host, record, options, skier } = setup()
  start(result)
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  tick(10)
  expect(record).toHaveBeenCalledTimes(1)
  const prizeMoney = result === 'winner' ? 200 : result === 'last' ? 10 : 0
  expect(record.mock.calls[0]![1]).toMatchObject({ prizeMoney, xp: result === 'winner' ? 45 : result === 'last' ? 10 : 0 })
  expect(options.store.get(skier.id)).toMatchObject({ skier: { money: skier.money + prizeMoney } })
  expect(host.textContent).toContain(prizeMoney ? 'Paid' : 'No prize paid')
  expect([...host.querySelectorAll('th')].map(cell => cell.textContent))
    .toEqual(['Place', 'Name', 'Time', 'Gap', 'Missed gates'])
  expect(document.activeElement).toBe(host.querySelector('h3'))
  expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0)
  expect(frames.size).toBe(0)
})

it('retries with the same ID, then starts a new race with one loop', () => {
  const { start, record, control, options } = setup()
  record.mockReturnValueOnce({ ok: false, code: 'save-failed', message: 'Quota exceeded' })
  options.onRaceAgain.mockImplementation(() => { start('winner') })
  start('winner')
  tick(3)
  const retry = control('Try saving again')
  expect(window.scrollTo).toHaveBeenCalledOnce()
  retry.click()
  retry.click()
  expect(window.scrollTo).toHaveBeenCalledOnce()
  expect(record).toHaveBeenCalledTimes(2)
  expect(record.mock.calls[0]).toEqual(record.mock.calls[1])
  control('Race again').click()
  expect(frames.size).toBe(1)
  tick(3)
  expect(record.mock.calls[2]![1].raceId).not.toBe(record.mock.calls[1]![1].raceId)
})

it('releases the scene, observer and each global listener on removal', () => {
  const { host, start, record, scene } = setup()
  const add = vi.spyOn(window, 'addEventListener')
  const remove = vi.spyOn(window, 'removeEventListener')
  const watch = vi.spyOn(document, 'addEventListener')
  const unwatch = vi.spyOn(document, 'removeEventListener')
  const unmount = start()
  tick(35)
  host.remove()
  tick()
  unmount()
  for (const name of ['keydown', 'keyup', 'blur', 'resize']) {
    expect(remove).toHaveBeenCalledWith(name, add.mock.calls.find(c => c[0] === name)![1])
  }
  expect(unwatch).toHaveBeenCalledWith('visibilitychange', watch.mock.calls.find(c => c[0] === 'visibilitychange')![1])
  expect(disconnect).toHaveBeenCalledTimes(1)
  expect(scene.dispose).toHaveBeenCalledTimes(1)
  expect(frames.size).toBe(0)
  expect(record).not.toHaveBeenCalled()
})

it('steers right, pauses, respects button focus and never records a quit', () => {
  const { start, scene, record, control } = setup()
  start()
  const startX = (scene.draw.mock.lastCall![1] as Race).racers[0]!.state.x
  const key = (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code, cancelable: true }))
  expect(key('ArrowRight')).toBe(false)
  tick(40)
  const player = () => (scene.draw.mock.lastCall![1] as Race).racers[0]!.state
  expect(player().x).toBeGreaterThan(startX)
  window.dispatchEvent(new Event('blur'))
  tick(12)
  expect(player().edge).toBeLessThan(.3)
  key('KeyP')
  const paused = player()
  tick(5)
  expect(player()).toBe(paused)
  key('Escape')
  const leave = control('Leave race')
  leave.focus()
  expect(key('Space')).toBe(true)
  leave.click()
  expect(window.scrollTo).not.toHaveBeenCalled()
  expect(frames.size).toBe(0)
  expect(record).not.toHaveBeenCalled()
})

it('shows a way back when the renderer cannot start', () => {
  const { host, options, control, record } = setup()
  mountRace(host, options, () => { throw Error('No context') })
  expect(host.textContent).toContain('WebGL')
  control('Back').click()
  expect(options.onExit).toHaveBeenCalledOnce()
  expect(record).not.toHaveBeenCalled()
  expect(frames.size).toBe(0)
})

it('stays paused after hiding until explicitly resumed', () => {
  const { host, start, scene } = setup()
  start()
  tick(35)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  scene.draw.mockClear()
  tick(3)
  expect(scene.draw).not.toHaveBeenCalled()
  expect(host.textContent).toContain('Paused')
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }))
  tick()
  expect(scene.draw).toHaveBeenCalledOnce()
})

it('cleans up even when drawing the first frame fails', () => {
  const { start, host, scene, control, options } = setup()
  scene.draw.mockImplementationOnce(() => { throw Error() })
  start()
  expect(scene.dispose).toHaveBeenCalledOnce()
  expect(frames.size).toBe(0)
  expect(host.textContent).toContain('WebGL')
  control('Back').click()
  expect(options.onExit).toHaveBeenCalledOnce()
})

it('calls out the lost speed only while recovering and keeps the field labelled', () => {
  const { start, scene, host } = setup()
  start()
  const race = scene.draw.mock.lastCall![1] as Race
  const gate = race.course.gates[0]!
  race.phase = 'racing'
  race.countdown = 0
  Object.assign(race.racers[0]!.state, { s: gate.s - .01, x: gate.x + gate.width, speed: 15 })
  tick(2)
  expect(host.textContent).toContain('Missed gate! You lost speed')
  expect(host.querySelector('.race-miss .race-speed')).toBeTruthy()
  expect([...host.querySelectorAll('.race-track i')].map(dot => dot.getAttribute('title')))
    .toEqual(race.racers.map(r => r.name))
  tick(17)
  expect(host.querySelector('.race-miss')).toBeNull()
  expect(host.textContent).not.toContain('Missed gate!')
})
