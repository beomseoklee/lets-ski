import { el } from '../ui/dom'
import { MOTION } from './config'
import type { Race } from './types'

export function clock(seconds: number) {
  const ticks = Math.round(seconds * 100)
  return Math.floor(ticks / 6000) + ':' + ((ticks % 6000) / 100).toFixed(2).padStart(5, '0')
}

export function createHud(race: Race) {
  const position = el('strong')
  const time = el('span')
  const speed = el('span', { class: 'race-speed' })
  const gates = el('span')
  const stamina = el('progress', { attrs: { max: String(MOTION.stamina), 'aria-label': 'Stamina' } })
  const dots = race.racers.map(r => el('i', { attrs: { title: r.name } }))
  const track = el('div', { class: 'race-track', attrs: { 'aria-label': 'Course progress' } }, ...dots)
  const notice = el('strong', { class: 'race-notice', attrs: { 'aria-live': 'polite' } })
  const viewport = el('div', { class: 'race-view', attrs: { tabindex: '-1' } },
    el('div', { class: 'race-stats' }, position, time, speed, gates, el('label', {}, 'Stamina ', stamina)),
    notice, track)
  let lastPlace = 0
  let lastSpeed = -1
  let lastGate = -1
  let lastElapsed = -1
  let missed = 0
  let immunity = 0
  let message = ''
  let until = 0
  function update(current: Race, paused: boolean) {
    const player = current.racers[0]!.state
    if (player.elapsed !== lastElapsed) {
      const place = current.standings.find(r => !r.id)!.place
      const kmh = Math.round(player.speed * 3.6)
      if (place !== lastPlace) position.textContent = place + ' / ' + dots.length
      if (kmh !== lastSpeed) speed.textContent = kmh + ' km/h'
      if (lastGate !== player.nextGate)
        gates.textContent = player.nextGate - player.missed + ' passed · ' + player.missed + ' missed'
      time.textContent = clock(player.elapsed)
      viewport.classList.toggle('race-miss', player.missSlow > 0)
      if (stamina.value !== player.stamina) stamina.value = player.stamina
      for (let i = 0; i < dots.length; i++) {
        dots[i]!.style.left = current.racers[i]!.state.s / race.course.length * 100 + '%'
      }
      lastElapsed = player.elapsed
      lastPlace = place
      lastSpeed = kmh
      lastGate = player.nextGate
    }
    if (player.missed > missed || player.immunity > immunity) {
      message = player.missed > missed ? 'Missed gate! You lost speed' : 'Crash!'
      until = player.elapsed + 1.6
    }
    missed = player.missed
    immunity = player.immunity
    const text = paused ? 'Paused · P or Esc to resume' : current.countdown > 0 ? String(Math.ceil(current.countdown))
      : player.elapsed < until ? message : player.elapsed < .7 ? 'Go!' : ''
    if (notice.textContent !== text) notice.textContent = text
  }
  return { viewport, update }
}
