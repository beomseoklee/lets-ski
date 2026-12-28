import { expect, it } from 'vitest'
import { EQUIPMENT, SKIER_CLASSES } from '../skier'
import { OPPONENTS, canEnter, prizeFor, promotion, xpFor } from './index'

it('pays more for higher places and classes within the gear economy', () => {
  for (const reward of [prizeFor, xpFor]) {
    for (const [i, level] of SKIER_CLASSES.entries()) {
      for (let p = 1; p <= OPPONENTS + 1; p++) {
        const value = reward(level, p)
        expect(Number.isSafeInteger(value)).toBe(true)
        expect(value).toBeGreaterThan(reward(level, p + 1))
        if (i) expect(value).toBeGreaterThan(reward(SKIER_CLASSES[i - 1]!, p))
      }
    }
  }
  const cost = EQUIPMENT.find(e => e.tier === 2)!.price
  expect(prizeFor('beginner', 1)).toBe(200)
  expect(Math.ceil(cost / prizeFor('beginner', 1))).toBe(2)
  expect(prizeFor('master', 1)).toBe(2000)
})

it('admits unlocked classes and promotes only on a current-class podium', () => {
  for (const [i, unlockedClass] of SKIER_CLASSES.entries()) {
    for (const [j, level] of SKIER_CLASSES.entries()) {
      expect(canEnter({ unlockedClass }, level)).toBe(j <= i)
      expect(promotion(unlockedClass, level, 3, false)).toBe(i === j ? SKIER_CLASSES[i + 1] : undefined)
      expect(promotion(unlockedClass, level, 1, true)).toBeUndefined()
      expect(promotion(unlockedClass, level, 4, false)).toBeUndefined()
    }
  }
})
