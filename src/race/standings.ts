import type { Racer, Standing } from './types'

export function standings(racers: readonly Racer[]): Standing[] {
  const rows = racers.map(({ id, name, state }) => {
    const { finishTime, missed, dnf, s } = state
    return { id, name, finishTime, missed, dnf, s }
  })
  rows.sort((a, b) => {
    if (a.dnf !== b.dnf) return a.dnf ? 1 : -1
    if (a.finishTime !== null && b.finishTime !== null) return a.finishTime - b.finishTime || a.id - b.id
    if (a.finishTime !== b.finishTime) return a.finishTime === null ? 1 : -1
    return b.s - a.s || a.id - b.id
  })
  return rows.map(({ s: _distance, ...row }, i) => ({ ...row, place: i + 1 }))
}
