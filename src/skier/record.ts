import { DEFAULT_LOOK } from './look'
import { checksumMatches, skierChecksum } from './checksum'
import { EQUIPMENT, MAX_ABILITY, MAX_NAME_LENGTH } from './config'
import { validAmount, validLook } from './skier'
import { ABILITIES, EQUIPMENT_SLOTS, SKIER_CLASSES, type Skier } from './types'

/** Shared by browser saves and exported files. */
export const SAVE_VERSION = 5
export const CHANGED_MESSAGE = "This skier's data was changed or damaged, so it can't be played or exported."
const legacyAbilities = ['speed', 'turning', 'balance', 'stamina'] as const
export const nonblank = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
export const validName = (name: unknown) =>
  nonblank(name) && name === name.trim() && [...name].length <= MAX_NAME_LENGTH
export const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const uniqueStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && Array.from(value).every(nonblank) && new Set(value).size === value.length

export function damage(value: unknown, storedVersion?: number): string | undefined {
  const schema = storedVersion ?? SAVE_VERSION
  if (!record(value) || !nonblank(value.id) || !validName(value.name) || !validAmount(value.createdAt))
    return 'Invalid skier identity or creation time.'
  if (!validAmount(value.money) || !validAmount(value.xp) || !SKIER_CLASSES.some(c => c === value.unlockedClass))
    return 'Invalid money, XP or class.'
  if (storedVersion !== undefined && value.unlockedClass === 'olympic') return 'Invalid stored class.'
  if (schema === 5 && 'olympic' in value &&
    (storedVersion === undefined || value.olympic !== true || value.unlockedClass !== 'master')) return 'Invalid Olympic flag.'
  if (!uniqueStrings(value.appliedRaceIds)) return 'Invalid race history.'
  if (schema >= 2 && !validAmount(value.freeSessionsUsed)) return 'Invalid free session count.'
  if (schema >= 5 && !validLook(value.look)) return 'Invalid look.'
  const base = value.baseAbilities
  const keys = schema < 3 ? legacyAbilities : ABILITIES
  if (!record(base) || Object.keys(base).length !== keys.length || !keys.every(key => {
    const n = base[key]
    return typeof n === 'number' && n >= 0 && n <= MAX_ABILITY
  })) return 'Invalid base abilities.'
  const owned = value.ownedEquipment
  const worn = value.equipped
  if (!uniqueStrings(owned) || !owned.every(id => EQUIPMENT.some(item => item.id === id))
    || !EQUIPMENT.every(item => item.tier !== 1 || owned.includes(item.id))
    || !record(worn) || Object.keys(worn).length !== EQUIPMENT_SLOTS.length
    || !EQUIPMENT_SLOTS.every(slot => EQUIPMENT.some(item =>
      item.slot === slot && item.id === worn[slot] && owned.includes(item.id)))) return 'Invalid equipment.'
}

export interface SealedSkier { skier: Skier, checksum: string }

export function seal(skier: Skier, version: number): SealedSkier {
  // Sign what a reader will parse back, not in-memory details that JSON drops.
  const data = JSON.parse(JSON.stringify(skier)) as Skier & { olympic?: true }
  // Older v5 tabs reject unknown classes but preserve and sign extra fields.
  if (data.unlockedClass === 'olympic') {
    data.unlockedClass = 'master'
    data.olympic = true
  } else delete data.olympic
  return { skier: data, checksum: skierChecksum(data, version) }
}

/** Returns the skier only when the row is intact. */
export function unseal(row: unknown, version: number): Skier | undefined {
  if (!record(row) || Object.keys(row).length !== 2 || !('checksum' in row) || damage(row.skier, version)) return
  try {
    if (!checksumMatches(row.skier, version, row.checksum)) return
    const { olympic, ...skier } = row.skier as Skier & { olympic?: unknown }
    if (version === 5 && olympic === true) skier.unlockedClass = 'olympic'
    return version === 4 ? { ...skier, look: { ...DEFAULT_LOOK } } : skier
  } catch { /* Absurdly nested extra fields can exhaust the stack. */ }
}
