import type { Racer, Standing } from './types'

export function standings(racers: readonly Racer[]): Standing[] {
  const rows = racers.map(({ id, name, state }) => {
    const { finishTime, penalty, dnf, s } = state
    const totalTime = finishTime === null ? null : finishTime + penalty
    return { id, name, finishTime, penalty, totalTime, dnf, s }
  })
  rows.sort((a, b) => {
    if (a.dnf !== b.dnf) return a.dnf ? 1 : -1
    if (a.totalTime !== null && b.totalTime !== null) return a.totalTime - b.totalTime || a.id - b.id
    if (a.totalTime !== b.totalTime) return a.totalTime === null ? 1 : -1
    return b.s - a.s || a.id - b.id
  })
  return rows.map(({ s: _distance, ...row }, i) => ({ ...row, place: i + 1 }))
}
