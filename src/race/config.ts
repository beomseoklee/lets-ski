import type { SkierClass } from '../skier'

export const STEP = 1 / 60 // seconds per simulation tick
export const OPPONENTS = 7
export const PODIUM = 3
export const COUNTDOWN = 3 // GUESS seconds
export const TIME_LIMIT = 240 // GUESS seconds from start, shared by all racers
export const START_SPACING = 1.7 // GUESS metres between lanes
export const MISS_SPEED = .4 // GUESS fraction retained on missing a gate
export const MISS_SLOW = 1 // GUESS seconds of visual feedback

// GUESS course dimensions in metres, slope in degrees, rewards indexed by place - 1.
interface ClassConfig {
  length: number
  slope: number
  halfWidth: number
  bend: number
  gateCount: number
  gateWidth: number
  gateOffset: number
  obstacleCount: number
  iceCount: number
  ability: [number, number] // uniform range for each ability
  skill: number // fraction of predicted drift corrected
  error: number // maximum aim error in metres
  hesitation: number // maximum delay after a gate in seconds
  prizes: number[]
  xp: number[]
}

// GUESS prize amounts in dollars, from first through eighth.
export const CLASSES: Record<SkierClass, ClassConfig> = {
  beginner: {
    length: 800, slope: 16, halfWidth: 19, bend: 4,
    gateCount: 12, gateWidth: 8.5, gateOffset: 4, obstacleCount: 9, iceCount: 2,
    ability: [1, 15], skill: .78, error: 3.25, hesitation: .55,
    prizes: [200, 130, 90, 60, 40, 25, 15, 10], xp: [45, 38, 32, 27, 22, 18, 14, 10],
  },
  intermediate: {
    length: 1100, slope: 19, halfWidth: 17, bend: 5,
    gateCount: 16, gateWidth: 8, gateOffset: 4.5, obstacleCount: 16, iceCount: 4,
    ability: [14, 31], skill: .84, error: 3, hesitation: .4,
    prizes: [400, 260, 180, 120, 80, 50, 30, 20], xp: [75, 63, 54, 45, 38, 30, 23, 16],
  },
  advanced: {
    length: 1400, slope: 22, halfWidth: 15, bend: 6,
    gateCount: 20, gateWidth: 7.5, gateOffset: 5, obstacleCount: 24, iceCount: 6,
    ability: [31, 51], skill: .9, error: 2.2, hesitation: .3,
    prizes: [750, 490, 340, 225, 150, 95, 55, 35], xp: [115, 98, 84, 70, 58, 47, 36, 25],
  },
  expert: {
    length: 1750, slope: 25, halfWidth: 14, bend: 7,
    gateCount: 24, gateWidth: 7, gateOffset: 5.5, obstacleCount: 33, iceCount: 9,
    ability: [51, 72], skill: .95, error: 1.5, hesitation: .2,
    prizes: [1250, 810, 560, 375, 250, 155, 95, 60], xp: [165, 140, 120, 100, 83, 67, 51, 36],
  },
  master: {
    length: 2200, slope: 28, halfWidth: 13, bend: 8,
    gateCount: 29, gateWidth: 6.8, gateOffset: 6, obstacleCount: 44, iceCount: 12,
    ability: [75, 95], skill: 1, error: .8, hesitation: .1,
    prizes: [2000, 1300, 900, 600, 400, 250, 150, 100], xp: [230, 195, 166, 139, 115, 93, 71, 50],
  },
}

// GUESS terrain dimensions in metres.
export const TERRAIN = {
  wavelength: 380, // length of a full bend cycle
  clear: 40, // hazard-free start and finish
  clearance: 3, // free radius around the racing line
  treeChance: .5, // remaining obstacles are rocks
  minRadius: .8, maxRadius: 1.6, iceWidth: 9, iceLength: 18,
}

// GUESS response rates in 1/s, accelerations in m/s², durations in seconds.
export const MOTION = {
  gravity: 9.81, edgeScale: 1.05, // multiplier on profile turn response
  edgeBonus: 5, // response bonus for holding a steady edge
  carveBase: 9, carveBonus: 6, // lateral speed cap in m/s
  gripBase: .2, gripBonus: 9, // lateral damping plus stability bonus
  turnLoss: .09, // fraction of speed lost per second at full edge before stability
  tuckGain: .12, tuckBonus: .1, tuckTurning: .72, // speed bonus and steering multiplier
  brakeBase: 7, brakeBonus: 5, // deceleration plus stability bonus
  stumble: 1.2, immunity: 1, hitSpeed: .32, // fraction of speed retained on impact
  push: .5, // additional separation from obstacle in metres
  stamina: 100, regen: 3, fatigueThreshold: 15, fatigueLoss: .28, // regen in points/s, loss at zero stamina
  carve: .55, // lateral speed as fraction of forward speed
  iceLoss: .85, // fraction of grip lost before stability
  snowDrag: 1.1, returnRate: 4, inset: .5, // deep snow drag and edge spring
}

// GUESS aim time in seconds, avoidance distance and extra margin in metres.
export const DRIVER = {
  aimTime: .45, avoidAhead: 18, margin: 1,
  minCarve: 1, // steering calculation speed floor in m/s at launch
  reserve: 20, resume: 45, // stamina points to stop and restart tucking
  tuckSteer: .65, // release tuck for sharper turns
}
