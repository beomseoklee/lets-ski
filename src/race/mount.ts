import { SLOPE_CONFIG, type Slope } from './slopes'
import { getSkierControlProfile, type Skier, type SkierClass } from '../skier'
import { skierView } from '../ui/skier-view'
import type { SkierStore } from '../ui/context'
import { button, el, formatMoney } from '../ui/dom'
import type { RaceArt } from './art'
import { rivalFaces } from './faces'
import { gearLook, racerColor } from './gear-look'
import { PODIUM, STEP } from './config'
import { clock, createHud } from './hud'
import { createPace } from './pace'
import { createRace, stepRace } from './race'
import { prizeFor, xpFor } from './rewards'
import { createScene, type RaceScene } from './scene'
import { createRaceId, settleRace } from './settle'
import { createSound } from './sound'
import { createThumb } from './thumb'
import type { Input, Race } from './types'

interface MountOptions {
  art: RaceArt
  store: SkierStore
  skierId: string
  slope?: Slope
  skierClass: SkierClass
  onExit: (home?: boolean) => void
  onRaceAgain: () => void
}

const keys = new Set(['ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD', 'ArrowUp', 'KeyW',
  'ArrowDown', 'KeyS', 'Space', 'KeyM', 'KeyP', 'Escape'])

const placed = ({ place, dnf }: Race['standings'][number]) =>
  dnf ? 'DNF' : ['1st', '2nd', '3rd'][place - 1] ?? place + 'th'

function results(root: HTMLElement, options: MountOptions, race: Race, raceId: string, skier: Skier) {
  const { skierId, store, skierClass, onRaceAgain, onExit } = options
  const heading = el('h3', { text: 'Race results · ' + SLOPE_CONFIG[race.course.slope].name, attrs: { tabindex: '-1' } })
  const table = el('table', { class: 'race-results' })
  const header = table.createTHead().insertRow()
  for (const text of ['Place', 'Name', 'Finish', 'Penalty', 'Total', 'Gap', 'Falls']) header.append(el('th', { text }))
  const body = table.createTBody()
  const best = race.standings[0]!.total
  const look = gearLook(skier.equipped)
  for (const { id, place, name, finishTime, missed, penalty, total } of race.standings) {
    const row = body.insertRow()
    if (!id) row.className = 'race-player'
    const gap = best === null || total === null || place === 1 ? '—' : '+' + (total - best).toFixed(2)
    for (const value of [String(place), name, finishTime === null ? 'DNF' : clock(finishTime),
      penalty ? '+' + penalty + ' s' : '—', total === null ? '—' : clock(total), gap, String(race.racers[id]!.state.falls)])
      row.insertCell().textContent = value
    if (missed) row.cells[3]!.append(el('small', { text: missed + ' missed' }))
    const swatch = el('i', { class: 'race-color', attrs: { 'aria-hidden': 'true' } })
    swatch.style.backgroundColor = '#' + racerColor(id, look).toString(16).padStart(6, '0')
    row.cells[1]!.prepend(swatch)
  }
  // Penalties can cost whoever crossed the line first the win.
  const first = race.standings.reduce((a, b) => (b.finishTime ?? Infinity) < (a.finishTime ?? Infinity) ? b : a)
  const upset = first.finishTime !== null && first.place > 1 && el('p', { class: 'race-upset',
    text: `${first.id ? first.name : 'You'} crossed the line first, but ${first.penalty} s of penalties made it ${placed(first)}.` })
  const payment = el('p', { attrs: { 'aria-live': 'polite' } })
  // The player and the best rival, better place first.
  const rival = race.standings.find(r => r.id)!
  const pair = race.standings.filter(r => !r.id || r === rival)
    .map(r => ({ ...r, look: r.id ? rivalFaces(race.seed)[r.id - 1]! : skier.look }))
  const portraits = el('div', { class: 'race-podium' }, skierView({ skier, store }, undefined, pair).element,
    ...pair.map(r => el('p', {}, el('strong', { text: r.name }), (r.id ? '' : 'You · ') + placed(r))))
  const panel = el('div', { class: 'panel' }, heading,
    el('div', { class: 'race-finish' }, portraits, table), upset || '', payment,
    el('div', { class: 'actions' }, button('Race again', onRaceAgain, { class: 'btn-primary' }),
      button('Choose slope', () => onExit()), button('Home', () => onExit(true))))
  root.replaceChildren(panel)
  const { place, dnf } = race.standings.find(r => !r.id)!
  let saved = false
  function save() {
    if (saved || !panel.isConnected) return
    const outcome = settleRace(store, skierId, raceId, race.standings, skierClass)
    if (!outcome.ok) {
      payment.replaceChildren('Not paid. ' + outcome.message + ' ', button('Try saving again', save))
      return
    }
    saved = true
    const prize = dnf ? 0 : prizeFor(skierClass, place)
    const xp = dnf ? 0 : xpFor(skierClass, place)
    const unlocked = outcome.skier.unlockedClass
    const promotion = unlocked !== skier.unlockedClass ? ' · Unlocked ' + unlocked[0]!.toUpperCase() + unlocked.slice(1)
      : skierClass === 'olympic' && !dnf && place <= PODIUM ? ' · Olympic podium!' : ''
    payment.textContent = (prize ? (outcome.applied ? 'Paid ' : 'Already paid ') : 'No prize paid · ') +
      formatMoney(prize) + ' · +' + xp + ' XP · Levels gained ' + outcome.levelsGained + promotion +
      ' · Balance ' + formatMoney(outcome.skier.money)
  }
  save()
  heading.focus({ preventScroll: true })
  window.scrollTo(0, 0)
}

export function mountRace(container: HTMLElement, options: MountOptions,
  factory: typeof createScene = createScene): () => void {
  const { skierId, store, skierClass, onExit } = options
  const touch = !!window.matchMedia?.('(pointer: coarse)').matches
  const root = el('div', { class: touch ? 'race race-touch' : 'race' })
  container.replaceChildren(root)
  const sound = createSound()
  const held = new Set<string>()
  const thumb = touch ? createThumb() : undefined
  const pace = touch ? createPace() : undefined
  function clear() {
    held.clear()
    thumb?.clear()
  }
  let scene: RaceScene | undefined
  let observer: ResizeObserver | undefined
  let frame = 0
  let stopped = false
  function stop() {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(frame)
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', clear)
    window.removeEventListener('resize', resize)
    document.removeEventListener('visibilitychange', visibility)
    root.removeEventListener('pointerdown', sound.gesture)
    root.removeEventListener('pointerup', sound.gesture)
    root.classList.remove('race-touch')
    sound.dispose()
    observer?.disconnect()
    clear()
    scene?.dispose()
    scene = undefined
    options.art.dispose()
  }
  function unmount() {
    stop()
    root.remove()
  }
  function leave() {
    unmount()
    onExit()
  }
  function unavailable(message = 'The 3D race needs WebGL 2. Check browser graphics support and hardware acceleration.') {
    stop()
    root.replaceChildren(el('p', { class: 'error', text: message }), button('Back', leave))
  }

  const saved = store.get(skierId)
  if (!saved.ok) {
    unavailable(saved.message)
    return unmount
  }
  const { skier } = saved
  const raceId = createRaceId()
  let current = createRace({ skierClass, slope: options.slope, seed: Math.floor(Math.random() * 2 ** 32),
    playerName: skier.name, playerProfile: getSkierControlProfile(skier) })
  let previous = current
  const hud = createHud(current, touch)
  const input: Input = { steer: 0, tuck: false, brake: false }
  let paused = document.hidden
  let last: number | undefined
  let remainder = 0
  const mute = button('Mute', () => {
    toggleSound()
    hud.viewport.focus({ preventScroll: true })
  }, { class: 'race-mute', ariaLabel: 'Mute race audio' })
  mute.setAttribute('aria-pressed', String(sound.muted))
  mute.setAttribute('aria-keyshortcuts', 'M')
  const pauser = button('Pause', () => {
    pause(!paused)
    hud.viewport.focus({ preventScroll: true })
  }, { class: 'race-pause' })
  function toggleSound() {
    mute.setAttribute('aria-pressed', String(sound.toggle()))
  }
  function pause(value: boolean) {
    clear()
    paused = value
    sound.pause(value)
    last = undefined
    pace?.reset()
    root.classList.toggle('race-paused', paused)
    pauser.textContent = paused ? 'Resume' : 'Pause'
    if (paused) drawStill()
    hud.update(current, paused)
  }
  function visibility() {
    if (document.hidden) pause(true)
  }
  function down(event: KeyboardEvent) {
    if (!root.isConnected || !keys.has(event.code) || event.metaKey || event.ctrlKey || event.altKey ||
      document.activeElement !== mute && document.activeElement?.closest('button,input,a,textarea,select,[contenteditable]')) return
    if (document.activeElement === mute && event.code === 'Space') return
    event.preventDefault()
    if (event.code === 'KeyM') {
      if (!event.repeat) toggleSound()
      return
    }
    if (event.code === 'KeyP' || event.code === 'Escape') {
      if (!event.repeat && !document.hidden) pause(!paused)
    } else if (!paused) held.add(event.code)
    if (!paused && !event.repeat) sound.gesture()
  }
  function up(event: KeyboardEvent) {
    held.delete(event.code)
  }
  function resize() {
    drawStill(true)
  }
  function drawStill(resized = false) {
    if (stopped) return
    try {
      if (resized) scene!.resize()
      scene!.draw(previous, current, remainder / STEP, 0, paused)
    } catch {
      unavailable()
    }
  }
  function animate(now: number) {
    if (stopped) return
    if (!root.isConnected) return unmount()
    if (!paused && !document.hidden) {
      const elapsed = Math.max(0, (now - (last ?? now)) / 1000)
      const dt = Math.min(.1, elapsed)
      last = now
      remainder += dt
      const push = thumb?.input
      const steer = +(held.has('ArrowRight') || held.has('KeyD')) - +(held.has('ArrowLeft') || held.has('KeyA'))
      input.steer = steer || (push?.steer ?? 0)
      input.tuck = held.has('ArrowUp') || held.has('KeyW') || !!push?.tuck
      input.brake = held.has('ArrowDown') || held.has('KeyS') || held.has('Space') || !!push?.brake
      while (remainder >= STEP) {
        previous = current
        current = stepRace(previous, input)
        remainder -= STEP
        scene!.step?.(previous, current, input.brake)
        hud.step(previous, current)
        sound.step(previous, current, input.brake)
        if (current.phase === 'finished') {
          stop()
          results(root, options, current, raceId, skier)
          return
        }
      }
      try {
        if (pace?.slow(elapsed)) scene!.lighten?.()
        scene!.draw(previous, current, remainder / STEP, dt)
        hud.update(current, paused)
      } catch {
        return unavailable()
      }
    }
    frame = requestAnimationFrame(animate)
  }

  root.append(hud.viewport, el('div', { class: 'race-controls' },
    el('strong', { text: SLOPE_CONFIG[current.course.slope].name }),
    touch ? pauser : el('span', { text: '← → / A D steer · ↑ / W tuck · ↓ / S / Space brake · P / Esc pause · M mute · Place counts penalties' }),
    mute,
    button('Leave race', leave)), ...thumb ? [thumb.pad] : [])
  root.classList.toggle('race-paused', paused)
  if (paused) pauser.textContent = 'Resume'
  try {
    scene = factory(hud.viewport, current, options.art.textures, gearLook(skier.equipped),
      [skier.look, ...rivalFaces(current.seed)])
    // The class picker starts this race from a click, after loading local art.
    if (paused) sound.pause(true)
    else if (navigator.userActivation?.hasBeenActive !== false) sound.gesture()
    root.addEventListener('pointerdown', sound.gesture)
    // Phones only let a race start sounding once a touch ends.
    root.addEventListener('pointerup', sound.gesture)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', visibility)
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize)
      observer.observe(hud.viewport)
    }
    hud.viewport.focus()
    root.scrollIntoView?.({ block: 'nearest' })
    hud.update(current, paused)
    frame = requestAnimationFrame(animate)
    resize()
  } catch {
    unavailable()
  }
  return unmount
}
