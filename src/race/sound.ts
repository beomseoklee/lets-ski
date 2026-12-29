import { EFFECTS, OPPONENTS, VIEW } from './config'
import { countdownBeat } from './race'
import { edgeLoad } from './effects'
import { createRng } from './rng'
import type { Race } from './types'

const audio = EFFECTS.audio
const fadeMs = 5 * audio.fade * 1000
const preference = 'lets-ski:muted'

function graph(ctx: AudioContext) {
  const output = ctx.createGain()
  output.gain.value = 0
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = audio.limit
  limiter.ratio.value = audio.ratio
  limiter.attack.value = audio.attack
  limiter.release.value = audio.release
  output.connect(limiter).connect(ctx.destination)

  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const samples = buffer.getChannelData(0)
  const random = createRng(721)
  for (let i = 0; i < samples.length; i++) samples[i] = 2 * random() - 1

  function noise(type: BiquadFilterType, offset: number) {
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = type
    const gain = ctx.createGain()
    gain.gain.value = 0
    const stereo = ctx.createStereoPanner()
    source.connect(filter).connect(gain).connect(stereo).connect(output)
    source.start(0, offset)
    let silent = true
    return function mix(level: number, frequency: number, pan = 0) {
      if (silent && !level) return
      silent = !level
      const now = ctx.currentTime
      filter.frequency.setTargetAtTime(frequency, now, audio.smooth)
      gain.gain.setTargetAtTime(level, now, audio.smooth)
      stereo.pan.setTargetAtTime(pan, now, audio.smooth)
    }
  }
  const wind = noise('lowpass', 0)
  const scrape = noise('bandpass', .4)
  const rivals = Array.from({ length: OPPONENTS }, (_, i) => noise('bandpass', .6 + i * .17))

  function tone(cue: { hz: number, end?: number, duration: number, gain: number }, volume = cue.gain) {
    const { hz, duration, end = hz } = cue
    const now = ctx.currentTime
    const oscillator = ctx.createOscillator()
    const envelope = ctx.createGain()
    oscillator.frequency.setValueAtTime(hz, now)
    oscillator.frequency.exponentialRampToValueAtTime(end, now + duration)
    envelope.gain.setValueAtTime(0, now)
    envelope.gain.linearRampToValueAtTime(volume, now + .006)
    envelope.gain.exponentialRampToValueAtTime(.0001, now + duration)
    envelope.gain.linearRampToValueAtTime(0, now + duration + .005)
    oscillator.connect(envelope).connect(output)
    oscillator.start(now)
    oscillator.stop(now + duration + .005)
  }

  let count = Infinity
  function step(previous: Race, current: Race, brake: boolean) {
    const next = countdownBeat(current.countdown)
    if (previous.phase === 'countdown' && next < count) {
      tone(next ? audio.countdown : audio.go)
      count = next
    }
    if (current.phase !== 'racing') return
    const a = previous.racers[0]!.state, b = current.racers[0]!.state
    if (b.missed > a.missed) tone(audio.miss)
    else if (b.nextGate > a.nextGate) tone(audio.tick)
    if (b.falls > a.falls || b.stumble > a.stumble) tone(audio.thump)
    else if (b.landingImpact > 0) tone(audio.thump, Math.min(audio.thump.gain, .1 + .045 * b.landingImpact))

    const speed = Math.min(1, b.speed / VIEW.fast)
    const rush = speed * (b.airborne ? 1.35 : b.tucking ? 1.17 : 1)
    wind(audio.wind * rush, audio.breeze + audio.rush * rush)
    let ice = false
    for (let i = 0; i < current.course.ice.length; i++) {
      const patch = current.course.ice[i]!
      if (Math.abs(patch.s - b.s) <= patch.length / 2 && Math.abs(patch.x - b.x) <= patch.width / 2) {
        ice = true
        break
      }
    }
    const load = edgeLoad(b, brake)
    scrape(audio.scrape * load, b.fall ? audio.slide : (ice ? audio.ice : audio.edge) * (.65 + .7 * load))
    for (let i = 0; i < rivals.length; i++) {
      const r = current.racers[i + 1]!.state
      const dx = r.x - b.x
      const near = Math.max(0, 1 - Math.hypot(dx, r.s - b.s, r.y - b.y) / audio.earshot)
      const level = r.finishTime !== null ? 0 : .4 * r.speed / VIEW.fast + edgeLoad(r, false)
      rivals[i]!(audio.rival * near * level, r.fall ? audio.slide : audio.edge + r.speed * 24, Math.tanh(dx / 5))
    }
  }
  function fade(on: boolean) {
    output.gain.setTargetAtTime(on ? audio.gain : 0, ctx.currentTime, audio.fade)
  }
  return { step, fade }
}

export function createSound() {
  let muted = false
  try { muted = localStorage.getItem(preference) === '1' } catch { /* Device storage may be disabled. */ }
  let context: AudioContext | undefined
  let mix: ReturnType<typeof graph> | undefined
  let paused = false
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  function close() {
    try { void context?.close().catch(() => {}) } catch { /* Already unavailable. */ }
    context = mix = undefined
  }
  function dispose() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    try {
      if (mix && context?.state === 'running') {
        mix.fade(false)
        setTimeout(close, fadeMs)
        return
      }
    } catch { /* Close immediately if fading fails. */ }
    close()
  }
  function gesture() {
    if (closed || paused || muted || context?.state === 'running') return
    try {
      if (!context) {
        context = new AudioContext()
        mix = graph(context)
      }
      mix!.fade(true)
      void context.resume().catch(dispose)
    } catch { dispose() }
  }
  function pause(value: boolean) {
    paused = value
    clearTimeout(timer)
    if (!context || closed) return
    if (!value) gesture()
    try {
      mix!.fade(!value && !muted)
      if (value) timer = setTimeout(() => {
        try { void context?.suspend().catch(dispose) } catch { dispose() }
      }, fadeMs)
    } catch { dispose() }
  }
  function toggle() {
    muted = !muted
    try { localStorage.setItem(preference, muted ? '1' : '0') } catch { /* Keep the in-memory choice. */ }
    if (!muted) gesture()
    try { mix?.fade(!muted && !paused) } catch { dispose() }
    return muted
  }
  function step(previous: Race, current: Race, brake: boolean) {
    if (closed || paused || muted || !mix) return
    try { mix.step(previous, current, brake) } catch { dispose() }
  }
  return { get muted() { return muted }, toggle, gesture, pause, step, dispose }
}
