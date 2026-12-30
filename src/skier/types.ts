import type { Look } from './look'

export const SKIER_CLASSES = ['beginner', 'intermediate', 'advanced', 'expert', 'master', 'olympic'] as const
export type SkierClass = typeof SKIER_CLASSES[number]
export const ABILITIES = ['speed', 'turning', 'balance', 'stamina', 'strength'] as const
export type Ability = typeof ABILITIES[number]
export type Abilities = Record<Ability, number>
export const EQUIPMENT_SLOTS = ['skis', 'boots', 'poles', 'suit', 'helmet'] as const
export type EquipmentSlot = typeof EQUIPMENT_SLOTS[number]

interface Offer {
  id: string
  name: string
  tier: number
  price: number
  description: string
}
export interface EquipmentItem extends Offer {
  slot: EquipmentSlot
  bonuses: Partial<Abilities>
}
export interface TrainingOption extends Offer {
  gains: Partial<Abilities>
  xp: number
}
export interface Skier {
  look: Look
  id: string
  name: string
  xp: number
  unlockedClass: SkierClass
  baseAbilities: Abilities
  money: number
  ownedEquipment: string[]
  equipped: Record<EquipmentSlot, string>
  freeSessionsUsed: number
  appliedRaceIds: string[]
  createdAt: number
}
export interface RaceResult {
  raceId: string
  prizeMoney: number
  xp: number
  unlockClass?: SkierClass
}
export interface Failure {
  ok: false
  code: 'unknown-item' | 'unknown-training' | 'already-owned' | 'not-owned'
    | 'insufficient-money' | 'maxed' | 'no-free-sessions' | 'invalid-result' | 'overflow'
    | 'invalid-look' | 'invalid-name' | 'slots-full' | 'not-found' | 'invalid-skier'
    | 'corrupt-save' | 'newer-version' | 'save-failed' | 'healthy-save' | 'damaged'
    | 'nothing-to-export' | 'file-too-large' | 'not-skier-file' | 'newer-file' | 'damaged-file'
    | 'save-changed' | 'replace-needed'
  message: string
}
export type Result<T> = Failure | ({ ok: true } & T)
export type SkierResult = Result<{ skier: Skier }>
export type RaceOutcome = Result<{ skier: Skier, applied: boolean, levelsGained: number }>
export interface DamagedEntry {
  index: number
  id?: string
  name?: string
  reason: string
}
export interface ExportFile {
  filename: string
  text: string
  count: number
}
export interface ImportItem {
  incoming: Skier
  /** The healthy skier in this browser that the file would replace. */
  existing?: Skier
}
export interface ImportPlan {
  text: string
  /** Exact save text at preview time. */
  saved: string | null
  items: ImportItem[]
  needed: number
  free: number
  fits: boolean
}
