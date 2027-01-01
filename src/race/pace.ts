// Phones in low power mode cap the page at 30 frames a second, so only act below that.
const PACE = { frames: 60, slowest: 1 / 26, stall: .25 }

/** Reports each time a run of frames is too slow on average. Single stalls don't count. */
export function createPace() {
  let count = 0
  let total = 0
  function reset() {
    count = total = 0
  }
  function slow(seconds: number) {
    if (seconds <= 0 || seconds > PACE.stall) return false
    total += seconds
    if (++count < PACE.frames) return false
    const late = total / count > PACE.slowest
    reset()
    return late
  }
  return { slow, reset }
}
