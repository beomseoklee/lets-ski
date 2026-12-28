import { expect, it } from 'vitest'
import { getControlProfile } from '../skier'
import { COUNTDOWN, createRace, standings, STEP, stepRace, TIME_LIMIT } from './index'

const options = {
  skierClass: 'beginner', seed: 19, playerName: 'Ada',
  playerProfile: getControlProfile({ speed: 10, turning: 10, balance: 10, stamina: 10 }),
} as const
const idle = { steer: 0, brake: false, tuck: false }

it('counts down without movement and completes all opponents on player finish reproducibly', () => {
  let race = createRace(options)
  expect(race.racers).toHaveLength(8)
  for (let i = 0; i < COUNTDOWN / STEP; i++) race = stepRace(race, idle)
  expect(race.phase).toBe('racing')
  expect(race.racers.every(r => r.state.elapsed === 0)).toBe(true)
  const player = race.racers[0]!
  player.state = { ...player.state, s: race.course.length - .1, speed: 12 }
  const end = stepRace(race, idle)
  expect(end.phase).toBe('finished')
  expect(end.standings.every(row => row.totalTime !== null)).toBe(true)
  expect(stepRace(race, idle)).toEqual(end)
  expect(race.racers[1]!.state.s).toBe(0)
  expect(stepRace(end, idle)).toBe(end)
})

it('ends both idle and continuously braking runs within the cap', () => {
  for (const brake of [true, false]) {
    let race = createRace(options)
    for (let i = 0; i <= (TIME_LIMIT + COUNTDOWN) / STEP && race.phase !== 'finished'; i++)
      race = stepRace(race, { ...idle, brake })
    expect(race.phase).toBe('finished')
    const player = race.racers[0]!.state
    expect(player.dnf).toBe(brake)
    if (brake) expect(player.elapsed).toBe(TIME_LIMIT)
  }
})

it('ranks by total time, then active distance, then DNF with stable bib ties', () => {
  const { racers } = createRace(options)
  const states = [
    { finishTime: 51, penalty: 3 }, { finishTime: 53 }, { finishTime: 54 },
    { s: 100, penalty: 30 }, { s: 99 }, { s: 200, dnf: true }, { s: 99 }, { s: 0 },
  ]
  racers.forEach((r, i) => Object.assign(r.state, states[i]))
  const rows = standings(racers.reverse())
  expect(rows.map(row => row.id)).toEqual([1, 0, 2, 3, 4, 6, 7, 5])
  expect(rows[1]).toMatchObject({ place: 2, totalTime: 54 })
})

it('caps the remaining field even if nobody else can reach the finish', () => {
  const race = createRace(options)
  race.phase = 'racing'
  for (const r of race.racers) r.state.elapsed = TIME_LIMIT - 2 * STEP
  Object.assign(race.racers[0]!.state, { s: race.course.length - .1, speed: 12 })
  const end = stepRace(race, idle)
  expect(end.phase).toBe('finished')
  expect(end.standings[0]!.dnf).toBe(false)
  expect(end.standings.slice(1).every(row => row.dnf && row.totalTime === null)).toBe(true)
})
