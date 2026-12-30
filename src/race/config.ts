import type { SkierClass } from '../skier'

export const STEP = 1 / 60 // seconds per simulation tick
export const OPPONENTS = 7
export const PODIUM = 3
export const BEAT = .7 // GUESS seconds per countdown beat
export const COUNTDOWN = 3 * BEAT
export const START_PUSH = { duration: 1.6, acceleration: 6.5, strokes: 2 } // GUESS seconds, peak m/s², pole strokes
export const TIME_LIMIT = 240 // GUESS seconds from start, shared by all racers
export const START_SPACING = 1.7 // GUESS metres between lanes
export const MISS_PENALTY = 3 // seconds added to the total time per missed gate

// GUESS course dimensions in metres, slope in degrees, rewards indexed by place - 1.
export interface ClassConfig {
  bend: number
  wavelength: number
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
  star: number // extra ability of the strongest rival
  skill: number // fraction of predicted drift corrected
  error: number // maximum aim error in metres before adjusting to the opening
  hesitation: number // maximum hesitation before a turn in seconds
  prizes: number[]
  xp: number[]
}

// GUESS gate widths and offsets in metres, prizes in dollars from first through eighth.
export const CLASSES: Record<SkierClass, ClassConfig> = {
  beginner: {
    length: 680, slope: 17, steepest: 23, halfWidth: 19,
    bend: 22, wavelength: 560,
    gateCount: 12, gateWidth: 9, gateOffset: 4.9,
    density: 3, features: 4, clearance: 3.2, speed: 15, skateSpeed: 5, reaction: 2.2,
    ability: [1, 15], star: 14, skill: .48, error: 3.35, hesitation: .47,
    prizes: [200, 130, 90, 60, 40, 25, 15, 10], xp: [45, 38, 32, 27, 22, 18, 14, 10],
  },
  intermediate: {
    length: 1100, slope: 20, steepest: 28, halfWidth: 17,
    bend: 28, wavelength: 480,
    gateCount: 19, gateWidth: 7.2, gateOffset: 3.9,
    density: 5.5, features: 6, clearance: 3, speed: 21, skateSpeed: 6, reaction: 2,
    ability: [26, 43], star: 8, skill: .7, error: 3, hesitation: .38,
    prizes: [400, 260, 180, 120, 80, 50, 30, 20], xp: [75, 63, 54, 45, 38, 30, 23, 16],
  },
  advanced: {
    length: 1400, slope: 24, steepest: 33, halfWidth: 15,
    bend: 32, wavelength: 460,
    gateCount: 23, gateWidth: 5.6, gateOffset: 3.3,
    density: 7.5, features: 8, clearance: 2.7, speed: 25, skateSpeed: 8, reaction: 1.8,
    ability: [37, 55.5], star: 4, skill: .82, error: 2.65, hesitation: .3,
    prizes: [750, 490, 340, 225, 150, 95, 55, 35], xp: [115, 98, 84, 70, 58, 47, 36, 25],
  },
  expert: {
    length: 1750, slope: 27, steepest: 36, halfWidth: 14,
    bend: 35, wavelength: 460,
    gateCount: 26, gateWidth: 4.8, gateOffset: 2.9,
    density: 9.5, features: 11, clearance: 2.45, speed: 30, skateSpeed: 11, reaction: 1.6,
    ability: [54, 70], star: 0, skill: .96, error: 1.6, hesitation: .24,
    prizes: [1250, 810, 560, 375, 250, 155, 95, 60], xp: [165, 140, 120, 100, 83, 67, 51, 36],
  },
  master: {
    length: 2200, slope: 30, steepest: 38, halfWidth: 13,
    bend: 38, wavelength: 480,
    gateCount: 29, gateWidth: 4.1, gateOffset: 2.3,
    density: 11.5, features: 13, clearance: 2.2, speed: 34, skateSpeed: 17, reaction: 1.4,
    ability: [69, 88], star: 0, skill: .97, error: 1.35, hesitation: .22,
    prizes: [2000, 1300, 900, 600, 400, 250, 150, 100], xp: [230, 195, 166, 139, 115, 93, 71, 50],
  },
  olympic: {
    length: 2500, slope: 32, steepest: 40, halfWidth: 12.5,
    bend: 42, wavelength: 530,
    gateCount: 31, gateWidth: 3.5, gateOffset: 1.85,
    density: 13, features: 15, clearance: 2.2, speed: 37, skateSpeed: 19, reaction: 1.4,
    ability: [75, 91], star: 0, skill: .98, error: 1.2, hesitation: .18,
    prizes: [3200, 2080, 1440, 960, 640, 400, 240, 160], xp: [315, 267, 227, 190, 157, 127, 97, 68],
  },
}

// GUESS terrain dimensions in metres.
export const TERRAIN = {
  variation: .04, // fractional variation in bend frequency
  bendScale: 89, // metres per radian
  bank: .07, bankFade: 100, // fraction of mean grade, metres
  easing: 4.3, spread: .45, // dimensionless profile exponent and variation
  wall: .33, opening: .13, wallScale: 139, shoulder: 18, // m/m, m/m, metres per radian, metres
  runout: 300, exitGrade: .65, // distance after finish, fraction of mean grade
  minimum: .55, // fraction of mean grade retained through rough snow
  start: 60, clear: 40, // hazard-free start and finish
  approach: 2, landing: 42, sightHeight: 1.7, sightMargin: .12,
  gateRun: .5, // seconds of smooth snow either side of a gate
  trail: 10, attempts: 40, // metres of bend lag, attempts per solid
  treeRadius: .26, crown: 5, // trunk radius, foliage/trunk ratio
  rockRadius: .92, stumpRadius: .43, stumpHeight: .95,
  logRadius: .36, logSpan: 5, logSkew: 2, // full across and downhill distances
  sizeSpread: .2, groupChance: .5, edgeChance: .6, pineNarrowChance: .8, // fractions
  hardness: { tree: .9, rock: 1, stump: .8, log: .7 }, // relative to rock
  groupSpacing: 2.6, narrowMargin: 2.1, near: 1.2, recovery: 2.1, // gap beyond corridor
  forestScale: 28, forestGap: .65, forestDepth: 16, clearing: 24,
  fieldWidth: 9, fieldLength: 18, dropWidth: 22, dropLength: 32,
  dropFace: 7.5, roundLip: 1, dropDepth: .66, smallDrop: .34,
  mogulHeight: .11, rutDepth: .06,
}

// GUESS response rates in 1/s, accelerations in m/s², durations in seconds.
export const MOTION = {
  skierRadius: .35, // metres
  dragOnset: 5.5, dragScale: .61, dragGrowth: .084, // m/s + fraction of top speed, 1/m
  gravity: 9.81, referencePitch: 23.7, glide: 1.1, // degrees, snow deceleration
  skate: 2.8,
  response: 5, gripBase: 6, gripBonus: 10, iceGrip: .16,
  turnBase: .85, turnScale: .32, // rad/s plus ability multiplier
  turnSpeed: 16, // m/s at which turn rate halves
  centerRate: 1.7, maxHeading: 70, // degrees
  tuckGain: .16, tuckBonus: .012, tuckTurning: .78, // speed bonus and steering multiplier
  tuckDraft: 3.32, tuckGlide: .98, // m/s minimum wind relief, snow friction fraction
  tuckAcceleration: 1.85, tuckDrive: 4.5, // m/s², extra fraction of available downhill acceleration
  carve: .5, edgeDrag: .045, edgeSave: .02, // fraction of speed lost per second at full edge, and saved by turning skill
  joltSpeed: 24, joltGrip: .3, joltLoss: .16, // m/s for full jolts, then shares of grip and of speed per second
  release: 2, releaseLimit: 1.1, // extra drag multiple above cruise, cap in m/s²
  brakeBase: 8, brakeBonus: 5,
  airTurn: .16, landingLoss: .018, softLanding: 1.5, // steering fraction, loss per m/s, threshold m/s
  stumble: 1.2, hitSpeed: .32, // fraction of speed retained on impact
  push: .65, // additional separation from obstacle in metres
  stamina: 100, regen: 3, fatigueThreshold: 15, fatigueLoss: .28, // regen in points/s, loss at zero stamina
  snowDrag: .58, returnRate: 3, inset: .65, // deep snow drag and edge spring
}

// GUESS distances in m, speeds and received impulses per unit mass in m/s, times in s.
export const CONTACT = {
  radius: .45, release: .12, vertical: 1.4, gentle: .35,
  grace: 3, merge: 6, // seconds from the start without falls, with only gentle contact
  restitution: .25, // fraction of closing speed restored
  skier: { light: .4, hard: 2.3 }, obstacle: { light: 3, hard: 12 }, landing: { light: 6, hard: 11 },
  beginnerHard: 4, // m/s for a hard skier impact on beginner snow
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
  tightGate: 5.5, queueTime: .2, // opening in metres, seconds either side of the gate
  poleRoom: .8, tightRoom: .33, // metres inside each pole, extra fraction of opening lost on tight turns
  wander: 5.5, // uncorrected mid-turn drift per second of delay, in aim errors
  decision: .1, lapse: .055, minLapse: .015, // decision seconds, per-gate lapse probability at zero skill and floor
  late: .55, wide: 1.55, // delay in seconds and aim error multiplier on a lapse
  reserve: 20, resume: 45, // stamina points to stop and restart tucking
  tuckSteer: .6, tuckEdge: .55, // release tuck for sharper turns
}

// GUESS world distances in metres, light intensities in lux, fog density in 1/m.
export const MOUNTAIN = {
  chunk: 80, beyond: 300, width: 120, snowTile: 14, valleyDepth: 40,
  ridge: 215, peakBase: 37, fog: .0031, sun: 3.2, sky: 1.65,
  draw: 520, treeSpacing: 6, markerSpacing: 8, grooming: 3, corduroy: .16, lipStripe: .45,
  markerHeight: 1.9, markerWidth: .16, shadowSoftness: .6,
  gatePole: .15, flagWidth: 1.2, arrowHeight: 4.1,
  shadowReach: 3.6, shadowSkew: .38, // length/height and uphill drift per metre
}

// GUESS metres, degrees, speed in m/s and damping rates in 1/s.
export const VIEW = {
  look: 45, launch: 24, pitchLook: 60, boost: 3, fast: 38,
  roll: 1.5, tilt: 9, follow: 7, viewResponse: 5, flex: 10,
  shallow: 15, steep: 38, correction: 15, shift: .12, // degrees, lens shift in frame heights
  startMargin: 5.5, lateralLag: 1.5, halfHeight: 10, // metres at the skier
  horizon: .135, feet: .7, // fractions from the top of the frame
  notice: 1.6, wobble: .48, flail: 28, // seconds, radians, rad/s
  tumbleLift: .85, prone: .29, twist: .65, splay: .3, // m, m, radians, radians
  lean: .65, airCrouch: .18, bumpCrouch: .13, // radians, metres
  skyDistance: 3000, far: 6500, skyHeight: .42, // height/radius
  // horizon height in each painting, texture coordinate
  treeLine: { beginner: .23, intermediate: .25, advanced: .36, expert: .36, master: .36, olympic: .36 },
}

// GUESS figure dimensions and pose offsets in metres, angles in radians.
export const FIGURE = {
  hip: .098, shoulder: .203, shoulderHeight: .426, neck: .553, ankle: .14,
  thigh: .425, shin: .415, upperArm: .31, forearm: .315, pole: 1.16,
  stand: .967, glide: .83, tuck: .64, prone: .18,
  setback: .14, tuckBack: .275, brakeBack: .23, lean: .37, hipDrop: .05,
  glidePitch: .4, tuckPitch: 1.36, airPitch: .72, counter: .24,
  wedge: .24, spread: .13, brakeRoll: .22, push: .24, sideRoll: .85,
  glideSpeed: 4, edgeSpeed: 15, // m/s to reach full stance
  kneeDrive: .42, headLift: .76, // fractions of edge and forward pitch
  standHand: [.12, -.535, -.21], glideHand: [.205, -.35, -.335], tuckHand: [-.135, -.195, -.47], airHand: [.55, -.075, -.12],
  proneHand: [.72, .66, -.096], proneAnkle: [.29, -.81, -.04], plantHand: [.33, .08, -.44],
  reachHand: [.2, -.06, -.52], driveHand: [.25, -.5, .24], // ends of a start pole stroke
  reachPole: .5, drivePole: 1.25, drivePitch: .62, driveDip: .09, driveCalm: .35, // radians, metres, reduced-motion fraction
  plant: [.04, .24, .4, .84], // fractions of the rise spent reaching, planting and releasing
  skiEdge: .066, skiReach: 1, knee: .09, glove: .075, basket: .05,
  markerRadius: .73, markerWidth: .14, markerOpacity: .84, // metres, metres, fraction
  polePitch: .99, tuckPolePitch: 1.51, poleYaw: .09, tuckPoleYaw: .46,
  swing: 1.65, windmill: 10, // amplitude in radians, rate in rad/s
  bump: .2, stumble: .2, // metres per m/s of vertical speed change, seconds
} as const

// GUESS cosmetic distances in metres, speeds in m/s, times in seconds.
export const EFFECTS = {
  tracks: { player: 120, rival: 50, spacing: .6, skiOffset: .19, width: .105, lift: .035 },
  spray: {
    count: 3200, rate: 950, drift: 60, burst: 170, fallBurst: 260, // particles/s, then per burst
    rival: .16, ahead: 60, behind: 12, calm: .3, ice: .7, // shares of the player's spray, and range in m
    kick: 5.6, skid: 3, brake: 4, // rival braking threshold in m/s²
    // Heavy grains fly in arcs. Powder hangs, slows and spreads.
    grain: { size: .15, grow: 0, life: .7, alpha: 1, drag: .5, weight: 1 },
    cloud: { size: .6, grow: 1.9, life: .85, alpha: .72, drag: 1.6, weight: .3 },
    cloudShare: .4,
  },
  flakes: { beginner: 180, intermediate: 300, advanced: 360, expert: 930, master: 660, olympic: 660 },
  snow: { width: 34, height: 26, depth: 28, fall: 1.7, drift: .52, size: .03 },
  detail: { rows: 64, perRow: 6, radius: .045 },
  valley: {
    ranges: [1520, 2040, 2600, 3320], relief: [70, 115, 170, 240], // crest distances past finish and heights above floor, m
    haze: .55, lakeDistance: 825, lakeWidth: 310, lakeDepth: 165, // centre and radii, m
    forestSpacing: .85, forestBuffer: 6, minPine: 5.1, maxPine: 10.9,
    frost: .09, flank: 290, apron: 42, toe: 92,
    crop: .115, // texture crop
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

// GUESS speed ratios to class approach speed, strength as a fraction of the distance to the skier.
// Screen distances are in half-heights of the view.
export const BLUR = {
  start: .7, full: 1.1, strength: .07, near: .5, // extra distance, so streaks show beside the skier
  reach: .8, // distance where streaks stop growing
  fade: .4, stop: .26, // seconds for a full change
  look: 45, response: 8, // metres of clearer path along velocity, damping in 1/s
  path: .1, pathFade: .28, pathKeep: .3, // half width, soft edge, blur left on the path
  sky: .55, farKeep: .12, // screen height where the painted peaks begin, blur left on the far valley and sky
}

// GUESS ice outlines, in shares of the mean radius unless noted.
export const ICE = {
  solid: .76, edge: 1.08, // fully slippery inside, plain snow outside
  wobble: .3, turn: .6, lonely: .3, // edge waves, radians, chance of no small patches
}

// GUESS natural shapes. Heights and lengths in radii of the solid part, distances in metres.
export const NATURE = {
  rock: 1.7, stump: TERRAIN.stumpHeight / TERRAIN.stumpRadius,
  log: Math.hypot(TERRAIN.logSpan, TERRAIN.logSkew) / 2 / TERRAIN.logRadius,
  levels: [42, 120, MOUNTAIN.draw], refresh: 3, behind: 25, // far end of each detail level
  lean: .07, stretch: .12, bounce: .42, grain: .7, // radians, then fractions of height and colour
}

// GUESS turn speed in rad/s, keyboard step and initial angles in radians.
// Framing in metres (target height, vertical span, camera lift).
export const SHOWCASE = {
  speed: .36, step: Math.PI / 6, spacing: 2.3, // rad/s, radians, metres between stands
  full:   { height: .78, span: 2.33, pitch: 1.12, angle: .55 },
  face:   { height: 1.585, span: .39, pitch: .12, angle: .14 },
  helmet: { height: 1.56, span: .59, pitch: .84, angle: 1.02 },
  suit:   { height: .96, span: 1.64, pitch: .44, angle: .32 },
  boots:  { height: .22, span: .79, pitch: 1.27, angle: .8 },
  poles:  { height: .52, span: 1.54, pitch: .55, angle: .36 },
  skis:   { height: .08, span: 2.18, pitch: 8, angle: .29 },
}

// GUESS town dimensions and visibility distances in metres.
export const TOWN = {
  road: 7,
  liftSpacing: 44, cableHeight: 13, clear: 400, mist: 1200, limit: .3,
}
