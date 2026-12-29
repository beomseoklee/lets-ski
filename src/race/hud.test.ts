import { expect, it, vi } from 'vitest'
import { getControlProfile } from '../skier'
import { createHud } from './hud'
import { createRace } from './race'
import { standings } from './standings'
import { VIEW } from './config'

function start() {
  const race = createRace({ skierClass: 'beginner', seed: 1, playerName: 'Ada',
    playerProfile: getControlProfile({ speed: 10, turning: 10, balance: 10, stamina: 10, strength: 10 }) })
  const player = race.racers[0]!.state
  return { race, player }
}

it('counts down the surface distance through a bend and a flat runout with one lookup per frame', () => {
  const { race, player } = start()
  const center = vi.fn((s: number) => .8 * Math.min(50, s))
  const height = vi.fn((s: number) => -.6 * Math.min(50, s))
  race.course = { ...race.course, length: 100, center, height,
    surface: s => ({ ds: s < 50 ? -.6 : 0, dx: 0, y: height(s) }) }
  const hud = createHud(race)
  const read = (label: string) => hud.viewport.querySelector('[aria-label="' + label + '"]')!.textContent
  center.mockClear()
  height.mockClear()
  // Each of the first 50 metres advances 0.8 m sideways and drops 0.6 m.
  for (const [s, distance, drop] of [[0, 121, 30], [25.75, 84, 15], [50, 50, 0], [99, 1, 0], [100, 0, 0]] as const) {
    player.s = s
    player.elapsed++
    hud.update(race, false)
    expect(read('Distance left')).toBe(distance + ' m')
    expect(read('Height left')).toBe(drop + ' m')
    expect(read('Slope')).toBe(s < 50 ? '31°' : '0°')
  }
  expect(center).not.toHaveBeenCalled()
  expect(height).toHaveBeenCalledTimes(5)
})

it('names each value with its visible label and only rewrites changed readings', () => {
  const { race, player } = start()
  Object.assign(player, { elapsed: 72.34, speed: 30, missed: 2, nextGate: 11, stamina: 83 })
  const hud = createHud(race)
  for (const r of race.racers) r.state.elapsed = 72.34
  race.standings = standings(race.racers, race.course)
  hud.update(race, false)
  const stats = hud.viewport.querySelector('.race-stats')!
  const readings = [...stats.querySelectorAll('output, progress')]
  expect(readings.map(value => value.getAttribute('aria-label'))).toEqual([
    'Place', 'Time + penalties', 'Speed', 'Gates passed / missed', 'Slope', 'Height left', 'Distance left', 'Stamina',
  ])
  for (const value of readings)
    expect(value.previousSibling?.textContent).toBe(value.getAttribute('aria-label'))
  expect(readings.slice(0, 4).map(value => value.textContent)).toEqual(['8 / 8', '1:12.34 +6 s', '108 km/h', '9 / 2'])
  expect(stats.querySelector('progress')!.value).toBe(83)

  const observer = new MutationObserver(() => {})
  observer.observe(stats, { childList: true, characterData: true, subtree: true })
  player.elapsed += .001
  player.speed += .01
  hud.update(race, false)
  expect(observer.takeRecords()).toHaveLength(0)
  player.elapsed += 1
  hud.update(race, false)
  expect(observer.takeRecords().map(record => record.target)).toEqual([readings[1]])
  observer.disconnect()
})

it('announces each missed gate above the course for a moment, ahead of a wobble', () => {
  const { race } = start()
  race.phase = 'racing'
  race.countdown = 0
  const hud = createHud(race)
  const notice = hud.viewport.querySelector('.race-notice')!
  function step(change: object) {
    const next = structuredClone({ ...race, course: null }) as unknown as typeof race
    next.course = race.course
    Object.assign(next.racers[0]!.state, change)
    hud.step(race, next)
    race.racers = next.racers
    hud.update(race, false)
  }
  step({ elapsed: 5, missed: 1 })
  expect(notice.textContent).toBe('Missed gate +3 s')
  expect(notice.classList.contains('race-penalty')).toBe(true)
  expect(hud.viewport.classList.contains('race-miss')).toBe(true)
  step({ elapsed: 5.1, stumble: 1 })
  expect(notice.textContent).toBe('Missed gate +3 s')
  step({ elapsed: 5.1 + VIEW.notice })
  expect(notice.textContent).toBe('')
  expect(hud.viewport.classList.contains('race-miss')).toBe(false)
})
