import { CLASSES, MISS_PENALTY } from './config'
import type { Course, Racer, Standing } from './types'

/**
 * Orders racers by total time: finish time plus penalties. Racers still on the course
 * use an estimate at one shared pace, so penalties count at once and places don't jump at the finish.
 */
export function standings(racers: readonly Racer[], { length, skierClass }: Pick<Course, 'length' | 'skierClass'>): Standing[] {
  const pace = CLASSES[skierClass].speed
  const rows = racers.map(({ id, name, state }) => {
    const { finishTime, elapsed, missed, dnf, s } = state
    const penalty = missed * MISS_PENALTY
    const estimate = (finishTime ?? elapsed + (length - s) / pace) + penalty
    return { s, estimate, row: { id, name, finishTime, missed, penalty, dnf,
      total: finishTime === null ? null : finishTime + penalty } }
  })
  rows.sort((a, b) => {
    if (a.row.dnf !== b.row.dnf) return a.row.dnf ? 1 : -1
    if (a.row.dnf) return b.s - a.s || a.row.id - b.row.id
    const crossed = (a.row.finishTime ?? Infinity) - (b.row.finishTime ?? Infinity) || 0
    // Equal totals go to whoever crossed first, or is further down the hill.
    const gap = a.estimate - b.estimate
    return (Math.abs(gap) > 1e-9 ? gap : 0) || crossed || b.s - a.s || a.row.id - b.row.id
  })
  return rows.map(({ row }, i) => ({ ...row, place: i + 1 }))
}
