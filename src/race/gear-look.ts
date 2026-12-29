import type { Skier } from '../skier'

// sRGB. The free set keeps the original player colours.
export const navy = 0x142846, snow = 0xf5fcff, steel = 0xa3b5ce
const red = 0xf0201a, blue = 0x008bfa, ice = 0x86daff, gold = 0xffb529
const black = 0x181c27, charcoal = 0x303544, indigo = 0x1f2f5e

const suits = [
  { id: 'suit-1', body: red, legs: indigo, yoke: 'stripe', zip: 0, stripe: 0, pads: false },
  { id: 'suit-2', body: blue, legs: 0x0876e2, yoke: 'white', zip: navy, stripe: snow, pads: false },
  { id: 'suit-3', body: red, legs: indigo, yoke: 'panels', zip: steel, stripe: 0, pads: true },
  { id: 'suit-4', body: charcoal, legs: black, yoke: 'piping', zip: gold, stripe: ice, pads: true },
] as const
const helmets = [
  { id: 'helmet-1', shell: indigo, rear: indigo, strap: red, rim: navy, vents: 0, ridge: false },
  { id: 'helmet-2', shell: blue, rear: snow, strap: blue, rim: snow, vents: 2, ridge: false },
  { id: 'helmet-3', shell: red, rear: red, strap: navy, rim: navy, vents: 3, ridge: false },
  { id: 'helmet-4', shell: black, rear: black, strap: black, rim: gold, vents: 3, ridge: true },
] as const
// GUESS cuff tops in metres above the ski base.
const boots = [
  { id: 'boots-1', trim: 0, shell: snow, cuff: snow, height: .265, buckles: 2, metal: steel, strap: steel },
  { id: 'boots-2', trim: blue, shell: snow, cuff: blue, height: .29, buckles: 2, metal: 0x79adcf, strap: snow },
  { id: 'boots-3', trim: ice, shell: red, cuff: red, height: .305, buckles: 3, metal: 0xe1e7f0, strap: navy },
  { id: 'boots-4', trim: gold, shell: black, cuff: ice, height: .32, buckles: 2, metal: gold, strap: charcoal },
] as const
// GUESS grip flare radii in metres.
const poles = [
  { id: 'poles-1', flare: .023, shaft: steel, grip: navy, band: steel, basket: red, pattern: 'plain' },
  { id: 'poles-2', flare: .033, shaft: snow, grip: blue, band: blue, basket: blue, pattern: 'double' },
  { id: 'poles-3', flare: .04, shaft: red, grip: red, band: snow, basket: red, pattern: 'split' },
  { id: 'poles-4', flare: .036, shaft: black, grip: gold, band: ice, basket: gold, pattern: 'inlay' },
] as const
const skis = [
  { id: 'skis-1', deck: red, edge: navy, binding: steel, band: snow, shape: 'round' },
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
export type GearLook = ReturnType<typeof gearLook>

const rivals = [0x0958d4, 0x388646, 0xf2b90c, 0x7135be, 0x07889c, 0x80542e, 0xce318e]
/** Main suit colour of a racer. Racer 0 is the player. */
export const racerColor = (id: number, look: GearLook) => id ? rivals[id - 1]! : look.suit.body
