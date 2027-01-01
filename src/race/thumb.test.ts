import { expect, it, vi } from 'vitest'
import { createThumb, thumbInput } from './thumb'

it.each([
  ['centre', 0, 0, { steer: 0, tuck: false, brake: false }],
  ['a resting thumb', .15, -.15, { steer: 0, tuck: false, brake: false }],
  ['up', .1, -.8, { steer: 0, tuck: true, brake: false }],
  ['down', 0, .8, { steer: 0, tuck: false, brake: true }],
  ['left', -.9, .1, { steer: -1, tuck: false, brake: false }],
  ['right, past the edge', 3, 0, { steer: 1, tuck: false, brake: false }],
  ['up and right', .7, -.7, { steer: 1, tuck: true, brake: false }],
  ['down and left', -.7, .7, { steer: -1, tuck: false, brake: true }],
])('reads %s', (_, x, y, input) => {
  expect(thumbInput(x, y)).toEqual(input)
})

it('steers gently for a small push', () => {
  const { steer } = thumbInput(-.44, 0)
  expect(steer).toBeCloseTo(-.5)
})

it('follows the newest thumb and lets go when it lifts', () => {
  const thumb = createThumb()
  const { pad } = thumb
  document.body.append(pad)
  pad.setPointerCapture = vi.fn()
  vi.spyOn(pad, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 200, 200, 200))
  const send = (type: string, pointerId: number, clientX = 0, clientY = 0) =>
    pad.dispatchEvent(new PointerEvent(type, { pointerId, clientX, clientY, cancelable: true }))
  send('pointermove', 1, 290, 300)
  expect(thumb.input.steer).toBe(0)
  send('pointerdown', 1, 290, 300)
  expect(thumb.input).toEqual({ steer: 1, tuck: false, brake: false })
  expect(pad.querySelector('.on')?.className).toContain('right')
  send('pointerdown', 2, 200, 210)
  send('pointermove', 1, 110, 300)
  send('pointerup', 1)
  expect(thumb.input).toEqual({ steer: 0, tuck: true, brake: false })
  thumb.clear()
  expect(thumb.input.tuck).toBe(false)
  send('pointermove', 2, 200, 390)
  expect(thumb.input.brake).toBe(true)
  send('pointercancel', 2)
  expect(thumb.input).toEqual({ steer: 0, tuck: false, brake: false })
  expect(pad.querySelector('.on')).toBeNull()
  pad.remove()
})
