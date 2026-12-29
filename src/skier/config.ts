import { ABILITIES, EQUIPMENT_SLOTS, type Ability, type EquipmentItem, type EquipmentSlot, type TrainingOption } from './types'

// All balance values are first guesses and tunable.
export const MAX_SKIERS = 5
export const MAX_NAME_LENGTH = 20
// Larger than any export of a full browser store.
export const MAX_IMPORT_BYTES = 8 * 1024 * 1024
// Shared by all zero-price options between completed races.
export const FREE_SESSIONS_PER_RACE = 3
export const START_MONEY = 0 // GUESS: dollars
export const START_ABILITY = 10
export const MAX_ABILITY = 100
export const MAX_LEVEL = 50
export const XP_STEP = 100
export const LEVEL_GAIN = 0.5
export const CONTROL = {
  turnResponse: [1, 4],
  stability: [0.1, 0.8],
  topSpeed: [12, 35],
  staminaDrain: [5, 1],
} as const

const specialties: Record<EquipmentSlot, Ability[]> = {
  skis: ['speed'], boots: ['turning'], poles: ['stamina', 'strength'], suit: ['speed'], helmet: ['balance'],
}
// Never rename these ids. Saves and public/art/equipment/<id>.png depend on them.
const tiers = [
  ['Starter', 0, 0], ['Sport', 400, 3], ['Pro', 1500, 6], ['Elite', 4000, 10],
] as const
export const EQUIPMENT: readonly EquipmentItem[] = EQUIPMENT_SLOTS.flatMap(slot =>
  tiers.map(([label, price, bonus], i) => ({
    id: `${slot}-${i + 1}`, name: `${label} ${slot}`, slot, tier: i + 1, price,
    bonuses: Object.fromEntries(specialties[slot].map(key => [key, bonus])),
    description: bonus ? `Adds ${bonus} to ${specialties[slot].join(' and ')}.`
      : `No bonus to ${specialties[slot].join(' or ')}.`,
  })))

const drills = [['Practice', 0, 0.2, 1], ['Coaching', 150, 2, 15], ['Workshop', 450, 5, 40]] as const
const strengthDrills = [
  ['Snow squats', 'Squat deep in the snow by the cabin'],
  ['Barbell coaching', 'Lift a barbell with a coach in the mountain gym'],
  ['Sled workshop', 'Push a weighted sled at the training center'],
] as const
export const TRAINING_OPTIONS: readonly TrainingOption[] = [
  ...ABILITIES.flatMap(ability => drills.map(([label, price, gain, xp], i) => {
    const strength = ability === 'strength' ? strengthDrills[i] : undefined
    return {
      id: `${ability}-${i + 1}`, tier: i + 1, price, xp, gains: { [ability]: gain },
      name: strength ? strength[0] : `${label} for ${ability}`,
      description: strength ? `${strength[1]} to gain ${gain} strength.` : `Improves ${ability} by ${gain}.`,
    }
  })),
  {
    id: 'camp-4', name: 'Alpine camp', tier: 4, price: 1800, xp: 120,
    gains: { speed: 6, turning: 6, balance: 6, stamina: 6, strength: 6 },
    description: 'Improves every ability by 6.',
  },
]
