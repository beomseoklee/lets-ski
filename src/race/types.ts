import type { Slope } from './slopes'
import type { getControlProfile, SkierClass } from '../skier'
import type { getHandling } from './handling'

export type ControlProfile = ReturnType<typeof getControlProfile>
export type Handling = ReturnType<typeof getHandling>
export interface Point { s: number, x: number }
export interface Gate extends Point { width: number }
export interface Obstacle extends Point {
  kind: 'tree' | 'rock' | 'stump' | 'log'
  radius: number // trunk for pines
  solid: true
  height: number
  hardness: number
  axis?: Point // log centre to end
}
export interface Feature extends Point {
  width: number
  length: number
  kind: 'moguls' | 'ruts' | 'ice' | 'drop' | 'narrow'
  height: number
}
/** An irregular outline: an ellipse turned from the fall line, with waves around its edge. */
export interface IcePatch extends Point {
  width: number // bounding box, m
  length: number
  reach: number // mean radii along and across, m
  span: number
  cos: number
  sin: number
  waves: { size: number, phase: number }[]
}
export interface Course {
  slope: Slope
  skierClass: SkierClass
  length: number
  halfWidth: number
  elevation: (s: number) => number // centre before local snow features
  height: (s: number, x: number) => number
  surface: (s: number, x: number) => { y: number, ds: number, dx: number, roughness?: number }
  center: (s: number) => number
  gates: Gate[]
  obstacles: Obstacle[]
  features: Feature[]
  ice: IcePatch[] // see iciness()
}
export interface Input { steer: number, tuck: boolean, brake: boolean }
export interface RacerState extends Point {
  speed: number
  vs: number
  vx: number
  y: number
  vy: number
  airborne: boolean
  impact: { obstacle: Obstacle, speed: number, angle: number } | null // m/s, radians from head-on
  lastInput: Input
  landingImpact: number // normal speed in m/s on touchdown
  heading: number // radians towards +x from -z
  edge: number // signed fraction of full edge angle
  stamina: number
  tucking: boolean
  stumble: number
  falls: number
  fall: { time: number, duration: number, source: 'skier' | 'obstacle' | 'landing' } | null
  protection: number
  nextGate: number // index, also count of gates crossed
  missed: number
  elapsed: number
  finishTime: number | null
  dnf: boolean
}
export interface Driver {
  skill: number
  reaction: number // ticks between decisions
  targets: { error: number, delay: number }[]
}
export interface Racer {
  id: number // player is 0, opponents in bib order
  name: string
  state: RacerState
  handling: Handling
  driver: Driver | null
}
export interface Standing {
  id: number
  name: string
  place: number
  finishTime: number | null // seconds on crossing the line
  missed: number
  penalty: number // seconds for missed gates so far
  total: number | null // finish time plus penalty
  dnf: boolean
}
export interface Race {
  seed: number
  contacts: number[] // open bib pairs
  course: Course
  phase: 'countdown' | 'racing' | 'finished'
  countdown: number
  racers: Racer[] // stable bib order
  standings: Standing[] // live place order
}
