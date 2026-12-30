import { CONTROL } from '../skier'
import { MOTION as m } from './config'
import type { ControlProfile, Handling } from './types'

export function getHandling(profile: ControlProfile) {
  const { turnResponse, stability, topSpeed, staminaDrain } = profile
  return {
    edgeResponse: m.response + turnResponse,
    grip: m.gripBase + stability * m.gripBonus,
    turnRate: m.turnBase + m.turnScale * (turnResponse + stability),
    maxSpeed: topSpeed,
    tuckGain: m.tuckGain + stability * m.tuckBonus,
    brakePower: m.brakeBase + stability * m.brakeBonus,
    stability,
    carving: (turnResponse - CONTROL.turnResponse[0]) / (CONTROL.turnResponse[1] - CONTROL.turnResponse[0]),
    balance: (stability - CONTROL.stability[0]) / (CONTROL.stability[1] - CONTROL.stability[0]),
    strength: profile.strength,
    stumbleRecovery: m.stumble * (1 - stability),
    staminaDrain,
  }
}

export function turnRate(h: Handling, speed: number) {
  return h.turnRate / (1 + speed / m.turnSpeed)
}
