import { MOTION as m } from './config'
import type { ControlProfile } from './types'

export function getHandling(profile: ControlProfile) {
  const { turnResponse, stability, topSpeed, staminaDrain } = profile
  return {
    edgeResponse: turnResponse * m.edgeScale,
    grip: m.gripBase + stability * m.gripBonus,
    speedLossInTurn: m.turnLoss * (1 - stability),
    maxSpeed: topSpeed,
    tuckGain: m.tuckGain + stability * m.tuckBonus,
    brakePower: m.brakeBase + stability * m.brakeBonus,
    stability,
    stumbleRecovery: m.stumble * (1 - stability),
    staminaDrain,
  }
}
