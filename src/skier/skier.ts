import { DEFAULT_LOOK, LOOK_OPTIONS, LOOK_PARTS, type Look } from './look'
import { CONTROL, EQUIPMENT, FREE_SESSIONS_PER_RACE, LEVEL_GAIN, MAX_ABILITY, MAX_LEVEL, START_ABILITY, START_MONEY, TRAINING_OPTIONS, XP_STEP } from './config'
import { ABILITIES, SKIER_CLASSES, type Abilities, type Ability, type EquipmentSlot, type Failure, type RaceOutcome, type RaceResult, type Skier, type SkierResult, type TrainingOption } from './types'

export function fail(code: Failure['code'], message: string): Failure {
  return { ok: false, code, message }
}

function abilities(value: (key: Ability) => number): Abilities {
  return Object.fromEntries(ABILITIES.map(key => [key, value(key)])) as Abilities
}

export function newSkier(id: string, name: string, createdAt: number, look = DEFAULT_LOOK): Skier {
  const starter = EQUIPMENT.filter(item => item.tier === 1)
  return {
    id, name, createdAt, look: { ...look }, xp: 0, unlockedClass: SKIER_CLASSES[0], money: START_MONEY,
    baseAbilities: abilities(() => START_ABILITY), freeSessionsUsed: 0, appliedRaceIds: [],
    ownedEquipment: starter.map(item => item.id),
    equipped: Object.fromEntries(starter.map(item => [item.slot, item.id])) as Record<EquipmentSlot, string>,
  }
}

export function validLook(value: unknown): value is Look {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === LOOK_PARTS.length
    && LOOK_PARTS.every(part => Object.hasOwn(value, part)
      && LOOK_OPTIONS[part].some(option => option.id === (value as Look)[part]))
}

export function changeLook(skier: Skier, look: Look): SkierResult {
  return validLook(look) ? { ok: true, skier: { ...skier, look: { ...look } } }
    : fail('invalid-look', 'Choose a valid option for each part.')
}

// Advancing from level L costs L * XP_STEP. Thresholds are triangular numbers.
export function xpForLevel(level: number) {
  const n = Math.min(MAX_LEVEL, Math.max(1, Math.floor(level)))
  return XP_STEP * n * (n - 1) / 2
}
export function levelForXp(xp: number) {
  let level = 1
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++
  return level
}
export const getLevel = (skier: Skier) => levelForXp(skier.xp)
export function getLevelProgress(skier: Skier) {
  const level = getLevel(skier)
  const start = xpForLevel(level)
  return { level, currentXp: level === MAX_LEVEL ? 0 : skier.xp - start, neededXp: xpForLevel(level + 1) - start }
}

export const getBaseAbilities = (skier: Skier) => ({ ...skier.baseAbilities })
export function getEquipmentBonuses(skier: Skier) {
  const worn = EQUIPMENT.filter(item => skier.equipped[item.slot] === item.id)
  return abilities(key => worn.reduce((sum, item) => sum + (item.bonuses[key] ?? 0), 0))
}
export function getEffectiveAbilities(skier: Skier) {
  const bonus = getEquipmentBonuses(skier)
  return abilities(key => Math.min(MAX_ABILITY, skier.baseAbilities[key] + bonus[key]))
}
export function getControlProfile(a: Abilities) {
  const scale = ([low, high]: readonly [number, number], value: number) =>
    low + (high - low) * value / MAX_ABILITY
  return {
    turnResponse: scale(CONTROL.turnResponse, a.turning),
    stability: scale(CONTROL.stability, a.balance),
    topSpeed: scale(CONTROL.topSpeed, a.speed),
    staminaDrain: scale(CONTROL.staminaDrain, a.stamina),
    strength: a.strength / MAX_ABILITY,
  }
}
export const getSkierControlProfile = (skier: Skier) => getControlProfile(getEffectiveAbilities(skier))

function preview(skier: Skier, next: Skier) {
  const before = getEffectiveAbilities(skier)
  const after = getEffectiveAbilities(next)
  return { before, after, delta: abilities(key => after[key] - before[key]) }
}
const findItem = (id: string) => EQUIPMENT.find(item => item.id === id)
function wear(skier: Skier, id: string) {
  const item = findItem(id)
  return item ? { ...skier, equipped: { ...skier.equipped, [item.slot]: id } } : skier
}
export const previewEquipment = (skier: Skier, id: string) => preview(skier, wear(skier, id))
const unknownItem = () => fail('unknown-item', 'Unknown equipment.')
const insufficient = () => fail('insufficient-money', 'You do not have enough money.')

export function equip(skier: Skier, id: string): SkierResult {
  if (!findItem(id)) return unknownItem()
  if (!skier.ownedEquipment.includes(id)) return fail('not-owned', 'Buy this item first.')
  return { ok: true, skier: wear(skier, id) }
}
export function buyEquipment(skier: Skier, id: string): SkierResult {
  const item = findItem(id)
  if (!item) return unknownItem()
  if (skier.ownedEquipment.includes(id)) return fail('already-owned', 'You already own this item.')
  if (skier.money < item.price) return insufficient()
  return { ok: true, skier: {
    ...wear(skier, id), money: skier.money - item.price, ownedEquipment: [...skier.ownedEquipment, id],
  } }
}

function advance(skier: Skier, xp: number, gains: Partial<Abilities> = {}) {
  const bonus = (levelForXp(xp) - getLevel(skier)) * LEVEL_GAIN
  const baseAbilities = abilities(key => {
    const value = skier.baseAbilities[key] + (gains[key] ?? 0) + bonus
    return Math.min(MAX_ABILITY, Math.round(value * 100) / 100)
  })
  return { ...skier, xp, baseAbilities }
}
const findTraining = (id: string) => TRAINING_OPTIONS.find(option => option.id === id)
const maxed = (s: Skier, option: TrainingOption) =>
  ABILITIES.every(key => !option.gains[key] || s.baseAbilities[key] >= MAX_ABILITY)
const overflow = () => fail('overflow', 'This reward exceeds the safe money or XP limit.')

export function previewTraining(skier: Skier, id: string) {
  const option = findTraining(id)
  if (!option || maxed(skier, option) || !Number.isSafeInteger(skier.xp + option.xp)) return preview(skier, skier)
  return preview(skier, advance(skier, skier.xp + option.xp, option.gains))
}
export const NO_FREE_SESSIONS_MESSAGE = 'No free sessions left. Finish a race to get them back.'

export function getFreeSessionsLeft(skier: Skier): number {
  return Math.max(0, FREE_SESSIONS_PER_RACE - skier.freeSessionsUsed)
}

export function train(skier: Skier, id: string): SkierResult {
  const option = findTraining(id)
  if (!option) return fail('unknown-training', 'Unknown training session.')
  if (maxed(skier, option)) return fail('maxed', 'These base abilities are already at maximum.')
  const free = option.price === 0
  if (free && !getFreeSessionsLeft(skier)) return fail('no-free-sessions', NO_FREE_SESSIONS_MESSAGE)
  if (skier.money < option.price) return insufficient()
  const xp = skier.xp + option.xp
  if (!Number.isSafeInteger(xp)) return overflow()
  return { ok: true, skier: {
    ...advance(skier, xp, option.gains), money: skier.money - option.price,
    freeSessionsUsed: skier.freeSessionsUsed + (free ? 1 : 0),
  } }
}

export const validAmount = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
export function applyRaceResult(skier: Skier, result: RaceResult): RaceOutcome {
  const { raceId, prizeMoney, xp, unlockClass } = result
  if (typeof raceId !== 'string' || !raceId.trim() || !validAmount(prizeMoney) || !validAmount(xp)
    || (unlockClass !== undefined && !SKIER_CLASSES.includes(unlockClass))) {
    return fail('invalid-result', 'Check the race ID, prize money, XP and class.')
  }
  if (skier.appliedRaceIds.includes(raceId)) return { ok: true, applied: false, skier, levelsGained: 0 }
  const money = skier.money + prizeMoney
  const totalXp = skier.xp + xp
  if (!validAmount(money) || !validAmount(totalXp)) return overflow()
  const next = advance(skier, totalXp)
  const unlockedClass = unlockClass && SKIER_CLASSES.indexOf(unlockClass) > SKIER_CLASSES.indexOf(skier.unlockedClass)
    ? unlockClass : skier.unlockedClass
  return {
    ok: true, applied: true, levelsGained: getLevel(next) - getLevel(skier),
    skier: { ...next, money, unlockedClass, freeSessionsUsed: 0, appliedRaceIds: [...skier.appliedRaceIds, raceId] },
  }
}
