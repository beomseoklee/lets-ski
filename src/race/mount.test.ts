import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buyEquipment, equip, createSkierStore, SKIER_CLASSES } from '../skier'
import { renderCompete } from '../ui/compete'
import * as artModule from './art'
import * as mountModule from './mount'
import { TIME_LIMIT } from './config'
import { createHud } from './hud'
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
  const art = { textures: { snow: null, backdrop: null }, dispose: vi.fn() }
  const options = { art, store, skierId: saved.skier.id, skierClass: 'beginner' as const,
    onExit: vi.fn(), onRaceAgain: vi.fn() }
  function start(result?: 'winner' | 'last' | 'dnf') {
    return mountModule.mountRace(host, options, (_, race) => {
      if (result) {
        race.phase = 'racing'
        const state = race.racers[0]!.state
        state.falls = 2
        if (result === 'dnf') state.elapsed = TIME_LIMIT - .01
        else Object.assign(state, { elapsed: result === 'last' ? 210 : 30, s: race.course.length - .01, vs: 12, speed: 12 })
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
  expect(screen.querySelectorAll('button:disabled')).toHaveLength(SKIER_CLASSES.length - 1)
  expect(screen.querySelector('h2')?.tabIndex).toBe(-1)
  screen.querySelector('button')!.click()
  expect(document.activeElement).toBe(screen.querySelector('h2'))
  expect(screen.querySelector('h2')?.textContent).toBe('Choose a slope')
  expect(screen.querySelectorAll('article')).toHaveLength(4)
  expect(screen.querySelectorAll('[role="img"][aria-label$="of 5"]')).toHaveLength(16)
  screen.querySelector('button')!.click()
  screen.remove()
  await vi.dynamicImportSettled()
  expect(screen.textContent).toContain('Loading')
  expect(frames.size).toBe(0)
})

it('shows only the player, with a fallback outside the heading', async () => {
  const { host, options, skier } = setup()
  const screen = renderCompete({ store: options.store, skier, go: vi.fn(), commit: vi.fn() })
  host.append(screen)
  const heading = screen.querySelector('h2')!
  const view = heading.nextElementSibling!
  const player = view.querySelector('img')!
  expect(player.getAttribute('src')).toBe(import.meta.env.BASE_URL + 'art/skiers/player.png')
  expect(screen.querySelectorAll('article')).toHaveLength(SKIER_CLASSES.length)
  expect(screen.querySelectorAll('img')).toHaveLength(1)
  player.dispatchEvent(new Event('error'))
  expect(view.textContent).toBe('Ada')
  expect(heading.textContent).toBe('Compete')
  screen.querySelector('button')!.click()
  expect(screen.querySelector('skier-view')).toBeNull()
  screen.remove()
  await vi.dynamicImportSettled()
})

it('disposes pending art without mounting after leaving the picker', async () => {
  const { host, options, skier } = setup()
  let resolve!: (art: artModule.RaceArt) => void
  const pending = new Promise<artModule.RaceArt>(done => { resolve = done })
  const load = vi.spyOn(artModule, 'loadRaceArt').mockReturnValue(pending)
  const mount = vi.spyOn(mountModule, 'mountRace').mockReturnValue(vi.fn())
  const screen = renderCompete({ store: options.store, skier, go: () => screen.remove(), commit: vi.fn() })
  host.append(screen)
  screen.querySelector('button')!.click()
  expect(screen.querySelector('skier-view')).toBeNull()
  screen.querySelector('button')!.click()
  await vi.dynamicImportSettled()
  expect(load).toHaveBeenCalledExactlyOnceWith('beginner')
  screen.querySelector('button')!.click()
  resolve(options.art)
  await pending
  expect(mount).not.toHaveBeenCalled()
  expect(options.art.dispose).toHaveBeenCalledOnce()
})

it.each(['winner', 'last', 'dnf'] as const)('records exactly once for a %s, including zero rewards', result => {
  const { start, host, record, options, skier } = setup()
  const unmount = start(result)
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  tick(10)
  expect(options.art.dispose).toHaveBeenCalledOnce()
  expect(host.querySelector('img')).toBeNull()
  // Without WebGL the names stand alone. They match the table: the player and the best rival, better place first.
  expect(host.querySelector<HTMLElement>('skier-view')?.hidden).toBe(true)
  const rows = [...host.querySelectorAll('tbody tr')]
  const best = rows.find(row => !row.classList.contains('race-player'))!.children[1]!.textContent
  const captions = [...host.querySelectorAll('.race-podium p')].map(p => p.textContent)
  if (result === 'winner') expect(captions).toEqual(['AdaYou · 1st', best + '2nd'])
  else if (result === 'last') expect(captions).toEqual([best + '1st', 'AdaYou · 8th'])
  else expect(captions).toContain('AdaYou · DNF')
  const colors = rows.map(row => row.querySelector<HTMLElement>('.race-color')!.style.backgroundColor)
  expect(new Set(colors).size).toBe(rows.length)
  expect(record).toHaveBeenCalledTimes(1)
  const prizeMoney = result === 'winner' ? 200 : result === 'last' ? 10 : 0
  expect(record.mock.calls[0]![1]).toMatchObject({ prizeMoney, xp: result === 'winner' ? 45 : result === 'last' ? 10 : 0 })
  expect(options.store.get(skier.id)).toMatchObject({ skier: { money: skier.money + prizeMoney } })
  expect(host.textContent).toContain(prizeMoney ? 'Paid' : 'No prize paid')
  expect([...host.querySelectorAll('th')].map(cell => cell.textContent))
    .toEqual(['Place', 'Name', 'Finish', 'Penalty', 'Total', 'Gap', 'Falls'])
  expect(host.querySelector('.race-player td:last-child')?.textContent).toBe('2')
  expect(document.activeElement).toBe(host.querySelector('h3'))
  expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0)
  unmount()
  expect(options.art.dispose).toHaveBeenCalledOnce()
  expect(frames.size).toBe(0)
})

it('ranks by total time and says so when the first across the line loses', () => {
  const { host, record, scene, options } = setup()
  const unmount = mountModule.mountRace(host, options, (_, race) => {
    race.phase = 'racing'
    for (const r of race.racers) r.state.elapsed = 100
    const [player, rival] = race.racers.map(r => r.state)
    const end = { vs: 12, speed: 12, elapsed: 60, nextGate: race.course.gates.length }
    Object.assign(player!, end, { s: race.course.length - .01, missed: 2 })
    Object.assign(rival!, end, { s: race.course.length - 6, x: race.course.center(race.course.length) + 5 })
    return scene
  })
  tick(3)
  const rows = [...host.querySelectorAll('tbody tr')].map(row => [...(row as HTMLTableRowElement).cells].map(cell => cell.textContent))
  expect(record.mock.calls[0]![1].prizeMoney).toBe(130)
  expect(rows[1]!.slice(0, 5)).toEqual(['2', 'Ada', '1:00.00', '+6 s2 missed', '1:06.00'])
  expect(rows[0]![3]).toBe('—')
  expect(host.querySelector('.race-upset')?.textContent)
    .toBe('You crossed the line first, but 6 s of penalties made it 2nd.')
  expect([...host.querySelectorAll('.race-podium p')].map(p => p.textContent)).toEqual([rows[0]![1] + '1st', 'AdaYou · 2nd'])
  unmount()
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
  const { host, start, record, scene, options } = setup()
  const add = vi.spyOn(window, 'addEventListener')
  const remove = vi.spyOn(window, 'removeEventListener')
  const watch = vi.spyOn(document, 'addEventListener')
  const unwatch = vi.spyOn(document, 'removeEventListener')
  const unmount = start()
  tick(35)
  host.replaceChildren()
  tick()
  expect(options.art.dispose).toHaveBeenCalledOnce()
  unmount()
  for (const name of ['keydown', 'keyup', 'blur', 'resize']) {
    expect(remove).toHaveBeenCalledWith(name, add.mock.calls.find(c => c[0] === name)![1])
  }
  expect(unwatch).toHaveBeenCalledWith('visibilitychange', watch.mock.calls.find(c => c[0] === 'visibilitychange')![1])
  expect(options.art.dispose).toHaveBeenCalledOnce()
  expect(disconnect).toHaveBeenCalledTimes(1)
  expect(scene.dispose).toHaveBeenCalledTimes(1)
  expect(frames.size).toBe(0)
  expect(record).not.toHaveBeenCalled()
})

it('steers right, pauses, respects button focus and never records a quit', () => {
  const { start, scene, record, control, options } = setup()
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
  expect(scene.draw.mock.lastCall!.slice(3)).toEqual([0, true])
  scene.draw.mockClear()
  tick(5)
  expect(scene.draw).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('resize'))
  expect(scene.draw).toHaveBeenCalledOnce()
  expect(scene.draw.mock.lastCall!.slice(3)).toEqual([0, true])
  expect(player()).toBe(paused)
  key('Escape')
  const leave = control('Leave race')
  leave.focus()
  expect(key('Space')).toBe(true)
  leave.click()
  expect(options.art.dispose).toHaveBeenCalledOnce()
  expect(window.scrollTo).not.toHaveBeenCalled()
  expect(frames.size).toBe(0)
  expect(record).not.toHaveBeenCalled()
})

it('shows a way back when the renderer cannot start', () => {
  const { host, options, control, record } = setup()
  mountModule.mountRace(host, options, () => { throw Error('No context') })
  expect(host.textContent).toContain('WebGL')
  expect(options.art.dispose).toHaveBeenCalledOnce()
  control('Back').click()
  expect(options.art.dispose).toHaveBeenCalledOnce()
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
  expect(options.art.dispose).toHaveBeenCalledOnce()
  control('Back').click()
  expect(options.art.dispose).toHaveBeenCalledOnce()
  expect(options.onExit).toHaveBeenCalledOnce()
})

it('calls out the penalty for a moment and keeps the field labelled', () => {
  const { start, scene, host } = setup()
  start()
  const race = scene.draw.mock.lastCall![1] as Race
  const drop = Math.round(-race.course.height(race.course.length, race.course.center(race.course.length)))
  expect(host.querySelector('[aria-label="Height left"]')?.textContent).toBe(drop + ' m')
  const { ds } = race.course.surface(0, race.racers[0]!.state.x)
  expect(host.querySelector('[aria-label="Slope"]')?.textContent).toBe(Math.round(Math.atan(-ds) * 180 / Math.PI) + '°')
  const gate = race.course.gates[0]!
  race.phase = 'racing'
  race.countdown = 0
  Object.assign(race.racers[0]!.state, { s: gate.s - .01, x: gate.x + gate.width, vs: 15, speed: 15 })
  tick(2)
  expect(host.textContent).toContain('Missed gate +3 s')
  expect(host.querySelector('[aria-label="Gates passed / missed"]')?.textContent).toBe('0 / 1')
  expect(host.querySelector('.race-miss .race-time')).toBeTruthy()
  expect([...host.querySelectorAll('.race-track i')].map(dot => dot.getAttribute('title')))
    .toEqual(race.racers.map(r => r.name))
  tick(17)
  expect(host.querySelector('.race-miss')).toBeNull()
  expect(host.textContent).not.toContain('Missed gate!')
})

it('retains short collision and obstacle notices across skipped draw ticks', () => {
  const { start, scene } = setup()
  start()
  const race = scene.draw.mock.lastCall![1] as Race
  race.countdown = 0
  const hud = createHud(race)
  const player = race.racers[0]!
  const state = player.state
  const notice = hud.viewport.querySelector('.race-notice')!
  function check(changes: Partial<typeof state>, text: string) {
    const next = { ...race, racers: [{ ...player, state: { ...state, ...changes } }, ...race.racers.slice(1)] }
    hud.step(race, next)
    hud.step(next, next)
    hud.update(next, false)
    expect(notice.textContent).toBe(text)
  }
  check({ stumble: .2 }, 'Wobble')
  check({ falls: 1, fall: { source: 'skier', time: 0, duration: 2 } }, 'Collision! You fell')
  const obstacle = { s: 1, x: 0, radius: 1, kind: 'rock', solid: true, hardness: 1, height: 2 } as const
  check({ impact: { obstacle, speed: 12, angle: 0 } }, 'You hit a rock')
})

it('uses the gear saved at the start for the entire race', () => {
  const { host, options, scene, skier } = setup()
  const { store } = options
  expect(store.update(skier.id, s => buyEquipment({ ...s, money: 400 }, 'suit-2')).ok).toBe(true)
  const factory = vi.fn(() => scene)
  const stop = mountModule.mountRace(host, options, factory)
  expect(store.update(skier.id, s => equip(s, 'suit-1')).ok).toBe(true)
  tick(4)
  expect(factory).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.anything(), options.art.textures,
    expect.objectContaining({ suit: expect.objectContaining({ id: 'suit-2' }) }), expect.arrayContaining([skier.look]))
  stop()
})

it('keeps the slope on replay and puts it first when choosing again', async () => {
  const { host, options, skier, control } = setup()
  vi.spyOn(artModule, 'loadRaceArt').mockResolvedValue(options.art)
  const mount = vi.spyOn(mountModule, 'mountRace').mockReturnValue(vi.fn())
  host.append(renderCompete({ store: options.store, skier: { ...skier, unlockedClass: 'olympic' }, go: vi.fn(), commit: vi.fn() }))
  control('Race Olympic').click()
  control('Race Eagle Face').click()
  await vi.dynamicImportSettled()
  mount.mock.lastCall![1].onRaceAgain()
  await vi.dynamicImportSettled()
  expect(mount).toHaveBeenCalledTimes(2)
  for (const [, opts] of mount.mock.calls) expect(opts).toMatchObject({ skierClass: 'olympic', slope: 'face' })
  mount.mock.lastCall![1].onExit()
  expect(document.activeElement?.textContent).toBe('Choose a slope')
  expect(host.querySelector('article[aria-current] h3')?.textContent).toBe('Eagle Face')
  expect(host.querySelector('button')).toBe(control('Race Eagle Face'))
})

it('names the Olympic slope and celebrates a podium', () => {
  const { host, options, scene, skier, control } = setup()
  expect(options.store.update(skier.id, s => ({ ok: true, skier: { ...s, unlockedClass: 'olympic' } })).ok).toBe(true)
  const stop = mountModule.mountRace(host, { ...options, skierClass: 'olympic', slope: 'glacier' }, (_, race) => {
    race.phase = 'racing'
    Object.assign(race.racers[0]!.state, { elapsed: 30, s: race.course.length - .01, vs: 12, speed: 12 })
    return scene
  })
  expect(host.textContent).toContain('Blue Glacier')
  tick(3)
  expect(host.querySelector('h3')?.textContent).toContain('Blue Glacier')
  expect(host.textContent).toContain('Olympic podium!')
  control('Choose slope').click()
  expect(options.onExit).toHaveBeenCalledOnce()
  stop()
})

it('races by touch: one pad steers, tucks and brakes, and a button pauses', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
  const { start, host, scene, control } = setup()
  const lighten = vi.fn()
  Object.assign(scene, { lighten })
  start()
  const root = host.querySelector('.race')!
  const pad = host.querySelector<HTMLElement>('.race-pad')!
  vi.spyOn(pad, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 200))
  const touch = (type: string, clientX = 100, clientY = 100) =>
    pad.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX, clientY, bubbles: true }))
  const player = () => (scene.draw.mock.lastCall![1] as Race).racers[0]!.state
  touch('pointerdown', 180, 20)
  tick(40)
  expect(player().lastInput).toMatchObject({ steer: 1, tuck: true, brake: false })
  touch('pointermove', 100, 190)
  tick()
  expect(player().lastInput).toMatchObject({ steer: 0, tuck: false, brake: true })
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft' }))
  tick()
  expect(player().lastInput).toMatchObject({ steer: -1, brake: true })
  control('Pause').click()
  expect(root.classList.contains('race-paused')).toBe(true)
  expect(host.querySelector('.race-notice')?.textContent).toBe('Paused')
  control('Resume').click()
  tick()
  expect(player().lastInput).toMatchObject({ steer: 0, tuck: false, brake: false })
  // The test clock runs at ten frames a second.
  expect(lighten).not.toHaveBeenCalled()
  tick(61)
  expect(lighten).toHaveBeenCalledOnce()
})

it('returns to the normal page for touch results, and adds nothing for a mouse', () => {
  const mouse = setup()
  const stop = mouse.start()
  expect(mouse.host.querySelector('.race-pad, .race-pause, .race-touch')).toBeNull()
  stop()
  localStorage.clear()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
  const { start, host } = setup()
  start('winner')
  expect(host.querySelector('.race-touch .race-pad')).toBeTruthy()
  tick(3)
  expect(host.querySelector('.race-results')).toBeTruthy()
  expect(host.querySelector('.race-pad, .race-touch')).toBeNull()
})
