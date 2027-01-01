import { expect, it } from 'vitest'
import { createPace } from './pace'

const late = (seconds: number, frames = 130, pace = createPace()) =>
  Array.from({ length: frames }, () => pace.slow(seconds)).filter(Boolean).length

it('accepts 60 and 30 frames a second, and reports anything slower once per run', () => {
  expect(late(1 / 60)).toBe(0)
  expect(late(1 / 30)).toBe(0)
  expect(late(1 / 20)).toBe(2)
})

it('ignores single stalls and starts again after a pause', () => {
  const pace = createPace()
  late(1 / 60, 30, pace)
  expect(pace.slow(2)).toBe(false)
  expect(late(1 / 60, 30, pace)).toBe(0)
  late(1 / 20, 59, pace)
  pace.reset()
  expect(pace.slow(1 / 20)).toBe(false)
})
