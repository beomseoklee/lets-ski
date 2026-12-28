import type { createSkierStore, RaceOutcome, RaceResult, SkierClass } from '../skier'
import { prizeFor, promotion, xpFor } from './rewards'
import type { Standing } from './types'

let sequence = 0
// Persistence IDs are independent of replay seeds.
export function createRaceId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const bytes = globalThis.crypto?.getRandomValues?.(new Uint32Array(4))
  return [Date.now(), sequence++, bytes?.join('-') ?? performance.now()].join('-')
}

export function settleRace(store: ReturnType<typeof createSkierStore>, skierId: string, raceId: string,
  standings: readonly Standing[], level: SkierClass): RaceOutcome {
  const player = standings.find(row => row.id === 0)
  if (!player || standings.some(row => !row.dnf && row.finishTime === null))
    return { ok: false, code: 'invalid-result', message: 'Missing final race standings.' }
  const saved = store.get(skierId)
  if (!saved.ok) return saved
  const { place, dnf } = player
  const result: RaceResult = {
    raceId, prizeMoney: dnf ? 0 : prizeFor(level, place), xp: dnf ? 0 : xpFor(level, place),
  }
  const unlock = promotion(saved.skier.unlockedClass, level, place, dnf)
  if (unlock) result.unlockClass = unlock
  return store.recordRaceResult(skierId, result)
}
