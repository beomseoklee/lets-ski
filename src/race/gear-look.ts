import type { Skier } from '../skier'

// sRGB.
export const navy = 0x142846, snow = 0xf5fcff, steel = 0xa3b5ce
export const red = 0xf0201a, blue = 0x008bfa, ice = 0x86daff, gold = 0xffb529
export const black = 0x181c27, charcoal = 0x303544, indigo = 0x1f2f5e

const suits = [
  { id: 'suit-1', body: 0x74767d, legs: 0x4f6f97, yoke: 'plain', zip: 0x434755, stripe: 0, pads: false },
  { id: 'suit-2', body: blue, legs: 0x0876e2, yoke: 'white', zip: navy, stripe: snow, pads: false },
  { id: 'suit-3', body: red, legs: indigo, yoke: 'panels', zip: steel, stripe: 0, pads: true },
  { id: 'suit-4', body: charcoal, legs: black, yoke: 'piping', zip: gold, stripe: ice, pads: true },
] as const
const helmets = [
  { id: 'helmet-1', shell: 0x6b6d75, rear: 0x6b6d75, strap: 0x405d86, rim: navy, vents: 0, ridge: false },
  { id: 'helmet-2', shell: blue, rear: snow, strap: blue, rim: snow, vents: 2, ridge: false },
  { id: 'helmet-3', shell: red, rear: red, strap: navy, rim: navy, vents: 2, ridge: false },
  { id: 'helmet-4', shell: 0x2b2e3b, rear: 0x2b2e3b, strap: black, rim: gold, vents: 3, ridge: true },
] as const
// GUESS cuff tops in metres above the ski base.
const boots = [
  { id: 'boots-1', trim: 0, shell: 0x747780, cuff: 0x466591, height: .338, buckles: 2, metal: 0xb5b4b1, strap: 0x92908d },
  { id: 'boots-2', trim: blue, shell: snow, cuff: blue, height: .34, buckles: 2, metal: 0x79adcf, strap: snow },
  { id: 'boots-3', trim: ice, shell: red, cuff: red, height: .342, buckles: 3, metal: 0xe1e7f0, strap: navy },
  { id: 'boots-4', trim: gold, shell: black, cuff: ice, height: .345, buckles: 2, metal: gold, strap: charcoal },
] as const
// GUESS grip flare radii in metres.
const poles = [
  { id: 'poles-1', flare: .034, shaft: 0x858893, grip: 0x456b97, band: steel, basket: 0x394a70, pattern: 'plain' },
  { id: 'poles-2', flare: .033, shaft: snow, grip: blue, band: blue, basket: blue, pattern: 'double' },
  { id: 'poles-3', flare: .04, shaft: red, grip: red, band: snow, basket: red, pattern: 'split' },
  { id: 'poles-4', flare: .036, shaft: black, grip: gold, band: ice, basket: gold, pattern: 'inlay' },
] as const
const skis = [
  { id: 'skis-1', deck: 0x4674a3, edge: 0x474e5c, binding: 0x858893, band: 0x89b3dd, shape: 'round' },
  { id: 'skis-2', deck: blue, edge: navy, binding: snow, band: ice, shape: 'wide' },
  { id: 'skis-3', deck: red, edge: steel, binding: steel, band: navy, shape: 'race' },
  { id: 'skis-4', deck: black, edge: gold, binding: gold, band: ice, shape: 'taper' },
] as const

function pick<T extends { id: string }>(items: readonly T[], id?: string) {
  return items.find(item => item.id === id) ?? items[0]!
}

export function gearLook(ids: Partial<Skier['equipped']> = {}) {
  return {
    suit: pick(suits, ids.suit), helmet: pick(helmets, ids.helmet), boots: pick(boots, ids.boots),
    poles: pick(poles, ids.poles), skis: pick(skis, ids.skis),
  }
}
export const rivalGear = {
  suit: { ...suits[0], id: 'suit-rival', body: red, legs: navy, yoke: 'stripe', zip: 0 },
  helmet: { ...helmets[0], id: 'helmet-rival', shell: indigo, rear: indigo, strap: navy },
  boots: { ...boots[0], id: 'boots-rival', shell: snow, cuff: snow, metal: steel, strap: steel },
  poles: { ...poles[0], id: 'poles-rival', flare: .023, shaft: steel, grip: navy, band: steel, basket: red },
  skis: { ...skis[0], id: 'skis-rival', deck: red, edge: navy, binding: steel, band: snow },
} as const

export type GearLook = ReturnType<typeof gearLook> | typeof rivalGear

const rivals = [0x0958d4, 0x388646, 0xf2b90c, 0x7135be, 0x07889c, 0x80542e, 0xce318e]
/** Main suit colour of a racer. Racer 0 is the player. */
export const racerColor = (id: number, look: GearLook) => id ? rivals[id - 1]! : look.suit.body
