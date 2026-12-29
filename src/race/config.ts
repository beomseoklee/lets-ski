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
  steepest: number
  halfWidth: number
  gateCount: number
  gateWidth: number
  gateOffset: number
  density: number // on-piste solids per 100 m
  features: number
  clearance: number // corridor half width in m
  speed: number // expected approach speed in m/s
  skateSpeed: number // speed where recovery pushes stop, m/s
  reaction: number // seconds of clear sight
  ability: [number, number] // uniform range for each ability
  skill: number // fraction of predicted drift corrected
  error: number // maximum aim error in metres
  hesitation: number // maximum hesitation before a turn in seconds
  prizes: number[]
  xp: number[]
}

// GUESS prize amounts in dollars, from first through eighth.
export const CLASSES: Record<SkierClass, ClassConfig> = {
  beginner: {
    length: 680, slope: 12, steepest: 17, halfWidth: 19,
    gateCount: 12, gateWidth: 8.5, gateOffset: 4,
    density: 3, features: 4, clearance: 3.2, speed: 15, skateSpeed: 5, reaction: 2.2,
    ability: [3, 17], skill: .48, error: 3.1, hesitation: .6,
    prizes: [200, 130, 90, 60, 40, 25, 15, 10], xp: [45, 38, 32, 27, 22, 18, 14, 10],
  },
  intermediate: {
    length: 1100, slope: 15, steepest: 22, halfWidth: 17,
    gateCount: 16, gateWidth: 8, gateOffset: 4.5,
    density: 4.5, features: 6, clearance: 3, speed: 19, skateSpeed: 6, reaction: 2,
    ability: [26, 43], skill: .7, error: 3, hesitation: .38,
    prizes: [400, 260, 180, 120, 80, 50, 30, 20], xp: [75, 63, 54, 45, 38, 30, 23, 16],
  },
  advanced: {
    length: 1400, slope: 19, steepest: 28, halfWidth: 15,
    gateCount: 20, gateWidth: 7.5, gateOffset: 5,
    density: 6, features: 8, clearance: 2.7, speed: 23, skateSpeed: 8, reaction: 1.8,
    ability: [45, 65], skill: .82, error: 2.65, hesitation: .3,
    prizes: [750, 490, 340, 225, 150, 95, 55, 35], xp: [115, 98, 84, 70, 58, 47, 36, 25],
  },
  expert: {
    length: 1750, slope: 21, steepest: 31.5, halfWidth: 14,
    gateCount: 21, gateWidth: 7, gateOffset: 4.6,
    density: 7.5, features: 11, clearance: 2.45, speed: 27, skateSpeed: 11, reaction: 1.6,
    ability: [65, 80], skill: .96, error: 2, hesitation: .21,
    prizes: [1250, 810, 560, 375, 250, 155, 95, 60], xp: [165, 140, 120, 100, 83, 67, 51, 36],
  },
  master: {
    length: 2200, slope: 24, steepest: 32, halfWidth: 13,
    gateCount: 25, gateWidth: 6.8, gateOffset: 4.8,
    density: 9, features: 13, clearance: 2.2, speed: 30, skateSpeed: 15, reaction: 1.4,
    ability: [80, 100], skill: 1, error: 1.75, hesitation: .2,
    prizes: [2000, 1300, 900, 600, 400, 250, 150, 100], xp: [230, 195, 166, 139, 115, 93, 71, 50],
  },
}

// GUESS terrain dimensions in metres.
export const TERRAIN = {
  bend: 24, wavelength: 400, variation: .16, // amplitude, mean cycle, fractional variation
  bendScale: 89, // metres per radian
  bank: .1, bankFade: 100, // fraction of mean grade, metres
  flankGrade: .13, // outward descent, m/m
  runout: 170, exitGrade: .55, // distance after finish, fraction of mean grade
  minimum: .4, // fraction of mean grade retained through rough snow
  start: 60, clear: 40, // hazard-free start and finish
  approach: 2, landing: 42, sightHeight: 1.7, sightMargin: .12,
  treeRadius: .26, crown: 5, // trunk radius, foliage/trunk ratio
  rockRadius: .92, stumpRadius: .43, stumpHeight: .95,
  logRadius: .36, logSpan: 5, logSkew: 2, // full across and downhill distances
  sizeSpread: .2, groupChance: .5, edgeChance: .6, pineNarrowChance: .8, // fractions
  hardness: { tree: .9, rock: 1, stump: .8, log: .7 }, // relative to rock
  groupSpacing: 2.6, narrowMargin: 1.6, near: 1.2, recovery: 2.1, // gap beyond corridor
  forestScale: 28, forestGap: .65, forestDepth: 16, clearing: 24,
  fieldWidth: 9, fieldLength: 18, dropWidth: 22, dropLength: 32,
  dropFace: 7.5, roundLip: 1, dropDepth: .61, smallDrop: .34,
  mogulHeight: .11, rutDepth: .06,
}

// GUESS response rates in 1/s, accelerations in m/s², durations in seconds.
export const MOTION = {
  skierRadius: .35, // metres
  dragOnset: 4.5, dragScale: .69, dragGrowth: .124, // m/s + fraction of top speed, 1/m
  gravity: 9.81, referencePitch: 18, glide: .27, // degrees, snow deceleration
  skate: 2.8,
  response: 5, gripBase: 6, gripBonus: 10, iceGrip: .16,
  turnBase: .85, turnScale: .32, // rad/s plus ability multiplier
  turnSpeed: 16, // m/s at which turn rate halves
  centerRate: 1.7, maxHeading: 70, // degrees
  tuckGain: .23, tuckBonus: .02, tuckTurning: .78, // speed bonus and steering multiplier
  brakeBase: 8, brakeBonus: 5,
  airTurn: .16, landingLoss: .018, softLanding: 1.5, // steering fraction, loss per m/s, threshold m/s
  stumble: 1.2, hitSpeed: .32, // fraction of speed retained on impact
  push: .65, // additional separation from obstacle in metres
  stamina: 100, regen: 3, fatigueThreshold: 15, fatigueLoss: .28, // regen in points/s, loss at zero stamina
  snowDrag: .58, returnRate: 3, inset: .65, // deep snow drag and edge spring
}

// GUESS distances in m, speeds and received impulses per unit mass in m/s, times in s.
export const CONTACT = {
  radius: .45, release: .12, vertical: 1.4, grace: 3, gentle: .35,
  restitution: .25, // fraction of closing speed restored
  skier: { light: .4, hard: 2.2 }, obstacle: { light: 3, hard: 12 }, landing: { light: 6, hard: 11 },
  balanceSave: .9, strengthSave: .06, // reductions in fall probability
  shake: .38, tumble: .7, recovery: 2.6, balanceGain: .95, strengthGain: .15, rise: .55,
  friction: 3, // slide damping in 1/s
  protection: 2, rejoin: 12, // sight distance on recovery in m
}

// GUESS lookahead in seconds, distances in metres, angles in radians.
export const DRIVER = {
  lookTime: .69, minLook: 9, margin: 1.65, aimTime: .19,
  entry: .72, brakeAhead: .9, minBrake: 14, // turn time, braking horizon, minimum speed in m/s
  horizon: 1.6, minSight: 4, room: .65, // seconds, metres, metres
  passTime: 1.1, passRoom: .8, assertive: .18, // seconds, metres, metres
  wander: 5.5, // uncorrected mid-turn drift per second of delay, in aim errors
  decision: .1, lapse: .055, minLapse: .015, // decision seconds, per-gate lapse probability at zero skill and floor
  late: .55, wide: 1.55, // delay in seconds and aim error multiplier on a lapse
  reserve: 20, resume: 45, // stamina points to stop and restart tucking
  tuckSteer: .45, // release tuck for sharper turns
}

// GUESS world distances in metres, light intensities in lux, fog density in 1/m.
export const MOUNTAIN = {
  chunk: 80, beyond: 300, width: 120, snowTile: 14, valleyDepth: 205,
  ridge: 215, peakBase: 37, fog: .0031, sun: 3.2, sky: 1.65,
  draw: 520, treeSpacing: 6, markerSpacing: 12, grooming: 3, lipStripe: .45,
}

// GUESS metres, degrees, speed in m/s and damping rates in 1/s.
export const VIEW = {
  back: 8.5, look: 38, launch: 24, fov: 67, boost: 10, fast: 38,
  roll: 2.4, tilt: 6, horizonMargin: 6, follow: 7, viewResponse: 5, flex: 10,
  lateralLag: 1.5, framing: 21, // angle from view centre to skis
  notice: 1.6, wobble: .48, flail: 28, // seconds, radians, rad/s
  tumbleLift: .85, prone: .29, twist: .65, splay: .3, // m, m, radians, radians
  lean: .65, airCrouch: .18, bumpCrouch: .13, // radians, metres
  skyDistance: 3000, far: 6500, skyHeight: .42, treeLine: .405, // height/radius and horizon texture coordinate
}

// GUESS cosmetic distances in metres, speeds in m/s, times in seconds.
export const EFFECTS = {
  tracks: { player: 120, rival: 50, spacing: .6, skiOffset: .19, width: .105, lift: .035 },
  spray: {
    count: 1024, size: .094, life: .56, burst: 34, fallBurst: 82, rate: 150, // flakes/s
    kick: 4.8, skid: 3, brake: 4, // rival braking threshold in m/s²
  },
  flakes: { beginner: 180, intermediate: 300, advanced: 360, expert: 930, master: 660 },
  snow: { width: 34, height: 26, depth: 28, fall: 1.7, drift: .52, size: .055 },
  streak: { count: 22, threshold: 24, length: 1.25, opacity: .16 },
  detail: { rows: 64, perRow: 6, radius: .045 },
  valley: {
    ranges: [780, 1250, 1850, 2450], haze: .55, river: 395, bank: 23,
    forestSpacing: .85, forestBuffer: 6, minPine: 5.1, maxPine: 10.9,
    frost: .09, shadowTint: .65, // colour blend fractions
    flank: 290, apron: 150, relief: [.026, .028, .03, .031], // ridge height / range
    crop: .115, mist: .48, mistStep: .11, // texture crop, colour blend fractions
  },
  // GUESS audio gains linear, frequencies in Hz, threshold in dB.
  audio: {
    gain: .58, limit: -10, smooth: .042, fade: .008, attack: .003, release: .16, ratio: 18,
    wind: .42, scrape: .32, rival: .075, earshot: 18,
    breeze: 260, rush: 1500, edge: 1400, ice: 4300, slide: 520,
    countdown: { hz: 550, duration: .22, gain: .12 }, go: { hz: 880, duration: .48, gain: .16 },
    miss: { hz: 185, end: 95, duration: .34, gain: .16 }, tick: { hz: 1280, end: 920, duration: .085, gain: .1 },
    thump: { hz: 106, end: 42, duration: .31, gain: .29 },
  },
}
