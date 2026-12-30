import { afterEach, expect, it, vi } from 'vitest'
import { createSkierStore, getControlProfile } from '../skier'
import { EFFECTS, OPPONENTS } from './config'
import { mountRace } from './mount'
import { createHud } from './hud'
import { createRace, stepRace } from './race'
import { createSound } from './sound'

const { audio } = EFFECTS

function param() {
  return {
    value: 0, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(),
  }
}
function node() {
  return { connect: vi.fn((next: unknown) => next) }
}

class FakeContext {
  static instances: FakeContext[] = []
  constructor() { FakeContext.instances.push(this) }
  state = 'suspended'
  currentTime = 2
  sampleRate = 8000
  destination = node()
  resume = vi.fn(async () => { this.state = 'running' })
  suspend = vi.fn(async () => { this.state = 'suspended' })
  close = vi.fn(async () => { this.state = 'closed' })
  createBuffer = () => ({ getChannelData: () => new Float32Array(this.sampleRate * 2) })
  createBufferSource = vi.fn(() => ({ ...node(), start: vi.fn() }))
  createDynamicsCompressor = vi.fn(() => ({
    ...node(), threshold: param(), ratio: param(), attack: param(), release: param(),
  }))
  createGain = vi.fn(() => ({ ...node(), gain: param() }))
  createBiquadFilter = vi.fn(() => ({ ...node(), frequency: param() }))
  createStereoPanner = vi.fn(() => ({ ...node(), pan: param() }))
  createOscillator = vi.fn(() => ({ ...node(), frequency: param(), start: vi.fn(), stop: vi.fn() }))
}

function race() {
  return createRace({ skierClass: 'expert', seed: 123, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 55, turning: 55, balance: 55, stamina: 55, strength: 55 }) })
}

afterEach(() => {
  FakeContext.instances.length = 0
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  document.body.replaceChildren()
})

it('requires a gesture, fades, suspends while paused and closes once on disposal', () => {
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  const sound = createSound()
  const start = race()
  sound.step(start, start, false)
  sound.pause(true)
  sound.pause(false)
  expect(FakeContext.instances).toHaveLength(0)
  sound.gesture()
  const ctx = FakeContext.instances[0]!
  expect(ctx.resume).toHaveBeenCalledOnce()
  expect(ctx.createBufferSource).toHaveBeenCalledTimes(OPPONENTS + 2)
  const limiter = ctx.createDynamicsCompressor.mock.results[0]!.value
  expect(limiter.threshold.value).toBeLessThan(0)
  expect(limiter.connect).toHaveBeenCalledWith(ctx.destination)
  sound.pause(true)
  sound.gesture()
  sound.step(start, start, false)
  expect(ctx.createOscillator).not.toHaveBeenCalled()
  expect(ctx.createGain.mock.results[0]!.value.gain.setTargetAtTime.mock.lastCall[0]).toBe(0)
  vi.advanceTimersByTime(60)
  expect(ctx.suspend).toHaveBeenCalledOnce()
  sound.pause(false)
  expect(ctx.resume).toHaveBeenCalledTimes(2)
  sound.dispose()
  sound.dispose()
  sound.gesture()
  vi.advanceTimersByTime(60)
  expect(ctx.close).toHaveBeenCalledOnce()
  expect(FakeContext.instances).toHaveLength(1)
})

it('synthesises distinct cues and responds to speed, tuck, air, ice, edge and nearby rivals', () => {
  vi.stubGlobal('AudioContext', FakeContext)
  vi.useFakeTimers()
  const sound = createSound()
  sound.gesture()
  const ctx = FakeContext.instances[0]!
  let current = race()
  const hud = createHud(current)
  const notice = hud.viewport.querySelector('.race-notice')!
  for (let tick = 0; tick <= 126; tick++) {
    const before = current
    if (tick) current = stepRace(current, { steer: 0, tuck: false, brake: false })
    sound.step(before, current, false)
    hud.update(current, false)
    const beat = Math.floor(tick / 42)
    expect(notice.textContent).toBe(['3', '2', '1', 'Go!'][beat])
    expect(ctx.createOscillator).toHaveBeenCalledTimes(beat + 1)
  }
  const tones = () => ctx.createOscillator.mock.results.map(r => r.value.frequency.setValueAtTime.mock.lastCall[0])
  expect(tones()).toEqual([audio.countdown.hz, audio.countdown.hz, audio.countdown.hz, audio.go.hz])
  expect(current.phase).toBe('racing')
  const player = current.racers[0]!.state, rival = current.racers[1]!.state
  const previous = race()
  const step = () => sound.step(previous, current, false)
  const gain = (index: number) => ctx.createGain.mock.results[index]!.value.gain.setTargetAtTime.mock.lastCall[0]
  const pitch = (index: number) => ctx.createBiquadFilter.mock.results[index]!.value.frequency.setTargetAtTime.mock.lastCall[0]
  const pan = ctx.createStereoPanner.mock.results[2]!.value.pan.setTargetAtTime
  Object.assign(player, { x: 0, speed: 10, edge: .7 })
  Object.assign(rival, { x: -3, speed: 22 })
  step()
  expect(pan.mock.lastCall[0]).toBeLessThan(0)
  expect(gain(3)).toBeGreaterThan(0)
  const wind = gain(1), scrape = gain(2), breeze = pitch(0), dry = pitch(1)
  player.speed = 25
  rival.x = 4
  step()
  expect(gain(1)).toBeGreaterThan(wind)
  expect(gain(2)).toBeGreaterThan(scrape)
  expect(pitch(0)).toBeGreaterThan(breeze)
  expect(pan.mock.lastCall[0]).toBeGreaterThan(0)
  const fast = gain(1)
  Object.assign(player, { tucking: true, x: current.course.ice[0]!.x, s: current.course.ice[0]!.s })
  rival.s = player.s + 100
  step()
  expect(gain(1)).toBeGreaterThan(fast)
  expect(pitch(1)).toBeGreaterThan(2 * dry)
  expect(gain(3)).toBe(0)
  Object.assign(player, { tucking: false, airborne: true })
  step()
  expect(gain(1)).toBeGreaterThan(fast)
  expect(gain(2)).toBe(0)
  Object.assign(player, { airborne: false, landingImpact: 3, nextGate: 1 })
  step()
  Object.assign(player, { landingImpact: 0, stumble: 1, missed: 1 })
  step()
  expect(tones().slice(-4)).toEqual([audio.tick.hz, audio.thump.hz, audio.miss.hz, audio.thump.hz])
  Object.assign(player, { falls: 1, fall: { source: 'skier', time: 0, duration: 2 }, stumble: 0, missed: 0, nextGate: 0 })
  step()
  expect(tones().at(-1)).toBe(audio.thump.hz)
  expect(pitch(1)).toBe(audio.slide)
  expect(gain(2)).toBeGreaterThan(0)
  player.speed = 0
  sound.step(current, current, false)
  expect(gain(2)).toBe(0)
  for (const oscillator of ctx.createOscillator.mock.results) {
    expect(oscillator.value.start).toHaveBeenCalledOnce()
    expect(oscillator.value.stop.mock.lastCall[0]).toBeGreaterThan(ctx.currentTime)
  }
  sound.dispose()
  vi.advanceTimersByTime(60)
  expect(ctx.close).toHaveBeenCalledOnce()
})

it('connects M and the accessible toggle, remembers mute between races and suspends on hide', () => {
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const store = createSkierStore(localStorage)
  const saved = store.create('Ada')
  if (!saved.ok) throw Error(saved.message)
  const before = localStorage.length
  const host = document.createElement('div')
  document.body.append(host)
  const start = () => mountRace(host, {
    store, skierId: saved.skier.id, skierClass: 'expert', onExit: vi.fn(), onRaceAgain: vi.fn(),
    art: { textures: { snow: null, backdrop: null }, dispose: vi.fn() },
  }, () => ({ draw: vi.fn(), dispose: vi.fn(), resize: vi.fn() }))
  const mute = () => host.querySelector<HTMLButtonElement>('button[aria-keyshortcuts="M"]')!
  const exit = start()
  expect(mute().getAttribute('aria-pressed')).toBe('false')
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM' }))
  expect(mute().getAttribute('aria-pressed')).toBe('true')
  expect(localStorage.length).toBe(before + 1)
  expect(store.get(saved.skier.id)).toMatchObject({ skier: saved.skier })
  exit()
  const leave = start()
  expect(mute().getAttribute('aria-pressed')).toBe('true')
  mute().click()
  expect(mute().getAttribute('aria-pressed')).toBe('false')
  expect(createSound().muted).toBe(false)
  const ctx = FakeContext.instances.at(-1)!
  hidden.mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  vi.advanceTimersByTime(100)
  expect(ctx.suspend).toHaveBeenCalledOnce()
  leave()
  expect(ctx.close).toHaveBeenCalledOnce()
})

it.each(['leaving', 'finishing'] as const)('stops all sound within a tenth of a second of %s', how => {
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  let frame: FrameRequestCallback | undefined
  vi.stubGlobal('requestAnimationFrame', vi.fn((next: FrameRequestCallback) => { frame = next; return 1 }))
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const store = createSkierStore(localStorage)
  const saved = store.create('Ada')
  if (!saved.ok) throw Error(saved.message)
  const host = document.createElement('div')
  document.body.append(host)
  mountRace(host, {
    store, skierId: saved.skier.id, skierClass: 'beginner', onExit: vi.fn(), onRaceAgain: vi.fn(),
    art: { textures: { snow: null, backdrop: null }, dispose: vi.fn() },
  }, () => ({ draw: vi.fn(), dispose: vi.fn(), resize: vi.fn() }))
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp' }))
  const ctx = FakeContext.instances.at(-1)!
  expect(ctx.state).toBe('running')
  if (how === 'leaving') [...host.querySelectorAll('button')].find(b => b.textContent === 'Leave race')!.click()
  else for (let now = 0; !host.querySelector('.race-results') && now < 400_000; now += 100) frame!(now)
  expect(host.querySelector('.race-results') !== null).toBe(how === 'finishing')
  vi.advanceTimersByTime(100)
  expect(ctx.state).toBe('closed')
})

it('keeps racing silently without storage, Web Audio, or a working graph', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error() })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error() })
  for (const backend of [undefined, class extends FakeContext {
    createGain = vi.fn(() => { throw Error() })
  }, class extends FakeContext {
    resume = vi.fn(async () => { throw Error() })
  }]) {
    vi.stubGlobal('AudioContext', backend)
    const sound = createSound()
    sound.gesture()
    await Promise.resolve()
    sound.step(race(), race(), false)
    expect(sound.toggle()).toBe(true)
    sound.pause(true)
    sound.dispose()
  }
  for (const ctx of FakeContext.instances) expect(ctx.close).toHaveBeenCalledOnce()
})
