import type { SkierClass } from '../skier'
import { CLASSES, type ClassConfig } from './config'
import type { Feature, Obstacle } from './types'

export const SLOPES = ['forest', 'glacier', 'face', 'bumps'] as const
export type Slope = typeof SLOPES[number]

interface SlopeConfig {
  name: string
  sentence: string
  steepness: number
  bends: number
  obstacles: number
  ice: number
  note: string // only claims the course or the simulated ability gains support
  pitch: number
  width: number
  bend: number
  wavelength: number
  density: number
  trees: number
  depth: number
  fields: number
  relief: number
  iceWidth: number
  chop: number // roughness between the fields, share of a full bump
  grip: number
  skid: number // speed lost to turns on this snow
  tire: number // how fast the legs tire
  solids: Obstacle['kind'][]
  kinds: Feature['kind'][]
}

// GUESS pitch adds degrees, width and bend add metres. Other modifiers multiply.
export const SLOPE_CONFIG: Record<Slope, SlopeConfig> = {
  forest: {
    name: 'Whisper Woods', sentence: 'Link tight turns between the pines and fallen logs.',
    steepness: 3, bends: 5, obstacles: 5, ice: 1, note: 'Most obstacles, and the tightest bends up to Master',
    pitch: 0, width: 4.5, bend: 0, wavelength: 1.08, density: .75, trees: 1.6, depth: .35,
    fields: .75, relief: 1, iceWidth: 1, chop: 0, grip: 1, skid: 1.25, tire: 1,
    solids: ['tree', 'tree', 'tree', 'rock', 'stump', 'log'],
    kinds: ['narrow', 'ruts', 'narrow', 'moguls', 'drop', 'ice'],
  },
  glacier: {
    name: 'Blue Glacier', sentence: 'Glide through sweeping bends and wide sheets of ice.',
    steepness: 3, bends: 2, obstacles: 2, ice: 5, note: 'The iciest slope',
    pitch: 0, width: 4, bend: 0, wavelength: 1.25, density: .65, trees: .015, depth: 1,
    fields: 1, relief: 1, iceWidth: 1.5, chop: 0, grip: .72, skid: 1, tire: 1,
    solids: ['rock'], kinds: ['ice', 'ice', 'ruts', 'ice', 'drop'],
  },
  face: {
    name: 'Eagle Face', sentence: 'Hold a long tuck over sharp drops on a steep, rocky face.',
    steepness: 5, bends: 1, obstacles: 2, ice: 2, note: 'The steepest slope',
    pitch: 3, width: 0, bend: -1, wavelength: 1.35, density: .55, trees: .18, depth: 1,
    fields: 1, relief: 1.2, iceWidth: 1, chop: 0, grip: 1, skid: 1, tire: 1.3,
    solids: ['rock'], kinds: ['drop', 'drop', 'ice', 'drop', 'ruts'],
  },
  bumps: {
    name: 'Rumble Run', sentence: 'Hold your edges through rows of moguls and deep ruts.',
    steepness: 3, bends: 3, obstacles: 2, ice: 1, note: 'Balance and stamina count more here',
    pitch: 0, width: 0, bend: 0, wavelength: 1.12, density: .5, trees: .65, depth: 1,
    fields: 1.6, relief: 1.5, iceWidth: 1, chop: .35, grip: 1, skid: 1, tire: 1,
    solids: ['tree', 'rock', 'stump'], kinds: ['moguls', 'ruts', 'moguls', 'ruts', 'ice'],
  },
}

export function courseConfig(level: SkierClass, slope: Slope): ClassConfig {
  const c = CLASSES[level], m = SLOPE_CONFIG[slope]
  const bend = c.bend + m.bend
  // Trees, tight bends and Olympic speed together leave too little time to react, so the bends open up.
  const ease = level === 'olympic' && slope === 'forest' ? 1.2 : 1
  return {
    ...c, slope: c.slope + m.pitch, steepest: c.steepest + m.pitch,
    bend, wavelength: Math.max(c.wavelength * m.wavelength * ease, 9 * bend),
    halfWidth: c.halfWidth + m.width, density: c.density * m.density,
    features: Math.round(c.features * m.fields),
  }
}
