import { el } from '../ui/dom'
import type { Input } from './types'

/** Fractions of the pad's radius. Inside `dead` the skis follow the course, as with no keys held. */
const PAD = { dead: .18, full: .7, press: .42, travel: .6 }

/** Push up to tuck, down to brake and sideways to steer. Diagonals do both. */
export function thumbInput(x: number, y: number): Input {
  const reach = Math.abs(x)
  return {
    steer: reach <= PAD.dead ? 0 : Math.sign(x) * Math.min(1, (reach - PAD.dead) / (PAD.full - PAD.dead)),
    tuck: -y >= PAD.press,
    brake: y >= PAD.press,
  }
}

export function createThumb() {
  const knob = el('i', { class: 'race-knob' })
  const mark = (className: string, text: string) => el('span', { class: className, text })
  const tuck = mark('tuck', 'Tuck'), brake = mark('brake', 'Brake')
  const left = mark('left', '◀'), right = mark('right', '▶')
  const pad = el('div', { class: 'race-pad', attrs: {
    role: 'group', 'aria-label': 'Ski control. Push up to tuck, down to brake, left or right to steer.',
  } }, tuck, left, right, brake, knob)
  let input = thumbInput(0, 0)
  let pointer: number | undefined

  function show(x: number, y: number) {
    input = thumbInput(x, y)
    const scale = PAD.travel / Math.max(1, Math.hypot(x, y)) * 50
    knob.style.left = 50 + x * scale + '%'
    knob.style.top = 50 + y * scale + '%'
    tuck.classList.toggle('on', input.tuck)
    brake.classList.toggle('on', input.brake)
    left.classList.toggle('on', input.steer < 0)
    right.classList.toggle('on', input.steer > 0)
  }
  /** Centre the control until the thumb next moves. */
  const clear = () => show(0, 0)
  function move(event: PointerEvent) {
    if (event.pointerId !== pointer) return
    const { left, top, width, height } = pad.getBoundingClientRect()
    show((event.clientX - left) / (width / 2 || 1) - 1, (event.clientY - top) / (height / 2 || 1) - 1)
  }
  function release(event: PointerEvent) {
    if (event.pointerId !== pointer) return
    pointer = undefined
    clear()
  }
  // The newest touch takes over, so a release the browser never reported can't lock the pad.
  pad.addEventListener('pointerdown', event => {
    event.preventDefault()
    pointer = event.pointerId
    move(event)
    pad.setPointerCapture?.(pointer)
  })
  pad.addEventListener('pointermove', move)
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) pad.addEventListener(type, release)
  pad.addEventListener('contextmenu', event => event.preventDefault())
  clear()
  return { pad, clear, get input() { return input } }
}
