import { el } from '../ui/dom'
import { BEAT, MISS_PENALTY, MOTION, VIEW } from './config'
import { countdownBeat } from './race'
import type { Course, Race } from './types'

export function clock(seconds: number) {
  const ticks = Math.round(seconds * 100)
  return Math.floor(ticks / 6000) + ':' + ((ticks % 6000) / 100).toFixed(2).padStart(5, '0')
}

// Accumulate 3D centreline lengths at the terrain's metre samples.
function profile({ length, center, height }: Course) {
  const remaining = new Float64Array(length + 1)
  let x = center(length), y = height(length, x)
  const finish = y
  for (let s = length - 1; s >= 0; s--) {
    const nextX = center(s), nextY = height(s, nextX)
    remaining[s] = remaining[s + 1]! + Math.hypot(1, nextX - x, nextY - y)
    x = nextX
    y = nextY
  }
  function distanceLeft(s: number) {
    if (s <= 0) return remaining[0]!
    if (s >= length) return 0
    const i = Math.floor(s)
    return remaining[i]! + (s - i) * (remaining[i + 1]! - remaining[i]!)
  }
  return { finish, distanceLeft }
}

export function createHud(race: Race, touch = false) {
  const { course } = race
  const { finish, distanceLeft } = profile(course)
  const stats = el('div', { class: 'race-stats' })
  function stat(label: string, className?: string) {
    const value = el('output', { class: className, attrs: { 'aria-label': label, 'aria-live': 'off' } })
    stats.append(el('label', {}, label, value))
    return (text: string) => {
      if (value.textContent !== text) value.textContent = text
    }
  }
  const place = stat('Place')
  const time = stat('Time + penalties', 'race-time')
  const speed = stat('Speed', 'race-speed')
  const gates = stat('Gates passed / missed')
  const slope = stat('Slope')
  const height = stat('Height left')
  const distance = stat('Distance left')
  const stamina = el('progress', { attrs: { max: String(MOTION.stamina), 'aria-label': 'Stamina' } })
  stats.append(el('label', {}, 'Stamina', stamina))
  const dots = race.racers.map(r => el('i', { attrs: { title: r.name } }))
  const track = el('div', { class: 'race-track', attrs: { 'aria-label': 'Course progress' } }, ...dots)
  const notice = el('strong', { class: 'race-notice', attrs: { 'aria-live': 'polite' } })
  const viewport = el('div', { class: 'race-view', attrs: { tabindex: '-1' } }, stats, notice, track)
  let lastElapsed = -1
  let message = ''
  let until = 0
  let missUntil = 0
  function step(previous: Race, current: Race) {
    const a = previous.racers[0]!.state, b = current.racers[0]!.state
    if (b.missed > a.missed) {
      message = `Missed gate +${(b.missed - a.missed) * MISS_PENALTY} s`
      missUntil = b.elapsed + VIEW.notice
    } else if (b.elapsed < missUntil) return
    else if (b.impact) message = 'You hit a ' + b.impact.obstacle.kind
    else if (b.falls > a.falls) message = b.fall?.source === 'landing' ? 'Hard landing! You fell' : 'Collision! You fell'
    else if (b.stumble > a.stumble) message = 'Wobble'
    else return
    until = b.elapsed + VIEW.notice
  }
  function update(current: Race, paused: boolean) {
    const player = current.racers[0]!.state
    if (player.elapsed !== lastElapsed) {
      const { ds, y } = course.surface(player.s, player.x)
      const { place: position, penalty } = current.standings.find(r => !r.id)!
      place(position + ' / ' + dots.length)
      time(clock(player.elapsed) + (penalty ? ` +${penalty} s` : ''))
      speed(Math.round(player.speed * 3.6) + ' km/h')
      gates(player.nextGate - player.missed + ' / ' + player.missed)
      slope(Math.round(Math.atan(-ds) * 180 / Math.PI) + '°')
      height(Math.max(0, Math.round(y - finish)) + ' m')
      distance(Math.round(distanceLeft(player.s)) + ' m')
      viewport.classList.toggle('race-miss', player.elapsed < missUntil)
      if (stamina.value !== player.stamina) stamina.value = player.stamina
      for (let i = 0; i < dots.length; i++) {
        dots[i]!.style.left = current.racers[i]!.state.s / race.course.length * 100 + '%'
      }
      lastElapsed = player.elapsed
    }
    const text = paused ? touch ? 'Paused' : 'Paused · P or Esc to resume' : current.countdown > 0 ? String(countdownBeat(current.countdown))
      : player.elapsed < until ? message : player.elapsed < BEAT ? 'Go!' : ''
    if (notice.textContent !== text) {
      notice.textContent = text
      notice.classList.toggle('race-countdown', !paused && current.countdown > 0)
      notice.classList.toggle('race-penalty', !paused && player.elapsed < missUntil)
    }
  }
  return { viewport, step, update }
}
