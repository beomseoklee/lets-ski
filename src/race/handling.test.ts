import { expect, it } from 'vitest'
import { getControlProfile } from '../skier'
import { getHandling } from './handling'

it('keeps even the lowest profile playable and improves every handling value', () => {
  const at = (n: number) => getHandling(getControlProfile({ turning: n, speed: n, balance: n, stamina: n, strength: n }))
  let prev = at(0)
  expect(prev.edgeResponse).toBeGreaterThanOrEqual(1)
  expect(prev.grip).toBeGreaterThan(1)
  expect(prev.stumbleRecovery).toBeLessThan(2)
  expect(prev.maxSpeed).toBeGreaterThan(10)
  for (let i = 1; i <= 100; i++) {
    const next = at(i)
    for (const key of ['maxSpeed', 'turnRate', 'grip', 'edgeResponse', 'stability', 'strength', 'balance', 'brakePower', 'tuckGain'] as const)
      expect(next[key]).toBeGreaterThan(prev[key])
    for (const key of ['stumbleRecovery', 'staminaDrain'] as const) {
      expect(next[key]).toBeGreaterThan(0)
      expect(next[key]).toBeLessThan(prev[key])
    }
    prev = next
  }
})
