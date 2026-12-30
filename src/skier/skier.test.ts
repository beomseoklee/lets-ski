import { expect, it } from 'vitest'
import * as api from './index'
import { newSkier } from './skier'

const s = newSkier('one', 'Ada', 0)
const funded = { ...s, money: 450 }
const race = { raceId: 'run', prizeMoney: 120, xp: 300, unlockClass: 'advanced' } as const
function success<T extends { ok: boolean }>(result: T) {
  if (!result.ok) throw Error(JSON.stringify(result))
  return result as Extract<T, { ok: true }>
}

it('starts in free gear with increasing prices and bonuses per slot', () => {
  expect(s.money).toBe(0)
  expect(api.ABILITIES).toEqual(['speed', 'turning', 'balance', 'stamina', 'strength'])
  expect(s.baseAbilities.strength).toBe(10)
  for (const slot of api.EQUIPMENT_SLOTS) {
    const items = api.EQUIPMENT.filter(item => item.slot === slot)
    expect(items.map(item => item.id)).toEqual([1, 2, 3, 4].map(i => `${slot}-${i}`))
    expect(s.equipped[slot]).toBe(items[0]?.id)
    expect(s.ownedEquipment).toContain(items[0]?.id)
    expect(items[0]?.price).toBe(0)
    let price = -1, total = -1
    for (const item of items) {
      const sum = Object.values(item.bonuses).reduce((a, b) => a + b, 0)
      expect(item.price).toBeGreaterThan(price)
      expect(sum).toBeGreaterThan(total)
      price = item.price
      total = sum
    }
  }
})

it('previews replacement, buys, equips and clamps without changing base', () => {
  const before = structuredClone(funded)
  const bought = success(api.buyEquipment(funded, 'skis-2')).skier
  expect(bought.money).toBe(50)
  expect(bought.equipped.skis).toBe('skis-2')
  expect(api.getEquipmentBonuses(bought)).toEqual({ speed: 3, turning: 0, balance: 0, stamina: 0, strength: 0 })
  expect(api.getBaseAbilities(bought)).toEqual(s.baseAbilities)
  expect(api.previewEquipment(s, 'skis-2').after).toEqual(api.getEffectiveAbilities(bought))
  expect(api.previewEquipment(bought, 'skis-3').delta.speed).toBe(3)
  expect(success(api.equip(bought, 'skis-1')).skier.equipped).toEqual(s.equipped)
  expect(api.buyEquipment(bought, 'skis-2')).toMatchObject({ code: 'already-owned' })
  expect(api.equip(s, 'skis-2')).toMatchObject({ code: 'not-owned' })
  expect(api.previewEquipment({ ...s, baseAbilities: { ...s.baseAbilities, speed: 99 } }, 'skis-4').delta.speed).toBe(1)
  expect(api.buyEquipment(s, 'skis-4')).toMatchObject({ code: 'insufficient-money' })
  expect(api.train(s, 'camp-4')).toMatchObject({ code: 'insufficient-money' })
  expect(funded).toEqual(before)
})

it('offers free and paid training and includes leveling in previews', () => {
  for (const key of api.ABILITIES) {
    const free = success(api.train(s, key + '-1')).skier
    const paid = success(api.train(funded, key + '-2')).skier
    expect(free.money).toBe(s.money)
    expect(free.baseAbilities[key]).toBe(10.2)
    expect(paid.money).toBeLessThan(funded.money)
    expect(paid.baseAbilities[key]).toBeGreaterThan(free.baseAbilities[key])
  }
  const close = { ...funded, xp: 99, baseAbilities: { ...s.baseAbilities, speed: 99.5 } }
  const trained = success(api.train(close, 'speed-2')).skier
  expect(api.previewTraining(close, 'speed-2').after).toEqual(trained.baseAbilities)
  expect(trained.baseAbilities.speed).toBe(100)
  expect(trained.baseAbilities.balance).toBe(10 + api.LEVEL_GAIN)
  expect(api.train(trained, 'speed-2')).toMatchObject({ code: 'maxed' })
  expect(trained.money).toBe(300)
  expect(api.train({ ...trained, money: 2000 }, 'camp-4').ok).toBe(true)
})

it('adds exactly two speed points after ten free sessions without leveling up', () => {
  let skier = s
  for (let i = 0; i < 10; i++) {
    if (!api.getFreeSessionsLeft(skier))
      skier = success(api.applyRaceResult(skier, { raceId: String(i), xp: 0, prizeMoney: 0 })).skier
    skier = success(api.train(skier, 'speed-1')).skier
  }
  expect(skier.xp).toBe(10)
  expect(api.getLevelProgress(skier).level).toBe(api.getLevelProgress(s).level)
  expect(skier.baseAbilities.speed).toBe(s.baseAbilities.speed + 2)
})

it('maps every ability monotonically', () => {
  const profile = (n: number) => api.getControlProfile({ speed: n, turning: n, balance: n, stamina: n, strength: n })
  expect(api.getSkierControlProfile(s)).toEqual(profile(10))
  for (let i = 1; i <= 100; i++) {
    const a = profile(i - 1), b = profile(i)
    expect(a.strength).toBe((i - 1) / 100)
    expect(b.strength).toBe(i / 100)
    expect(b.turnResponse).toBeGreaterThan(a.turnResponse)
    expect(b.stability).toBeGreaterThan(a.stability)
    expect(b.topSpeed).toBeGreaterThan(a.topSpeed)
    expect(b.staminaDrain).toBeLessThan(a.staminaDrain)
  }
})

it('inverts level thresholds, caps progress and awards every crossed level', () => {
  for (let i = 1; i <= api.MAX_LEVEL; i++) {
    expect(api.levelForXp(api.xpForLevel(i))).toBe(i)
    if (i > 1) expect(api.levelForXp(api.xpForLevel(i) - 1)).toBe(i - 1)
  }
  expect(api.getLevelProgress({ ...s, xp: Number.MAX_SAFE_INTEGER })).toEqual({ level: api.MAX_LEVEL, currentXp: 0, neededXp: 0 })
  const first = success(api.applyRaceResult(s, race))
  expect(first.levelsGained).toBe(2)
  expect(first.skier.baseAbilities.speed).toBe(10 + 2 * api.LEVEL_GAIN)
  expect(api.getLevelProgress(first.skier)).toEqual({ level: 3, currentXp: 0, neededXp: 300 })
  expect(success(api.applyRaceResult(first.skier, race)).skier).toBe(first.skier)
  const next = success(api.applyRaceResult(first.skier, { ...race, raceId: '2', unlockClass: 'beginner' }))
  expect(next.skier.unlockedClass).toBe('advanced')
  expect(next.skier.appliedRaceIds).toEqual(['run', '2'])
})

it('rejects invalid results and addition overflow', () => {
  for (const n of [-1, NaN, Infinity, 0.5, 2 ** 53]) {
    for (const key of ['xp', 'prizeMoney']) expect(api.applyRaceResult(s, { ...race, [key]: n }).ok).toBe(false)
  }
  expect(api.applyRaceResult(s, { ...race, raceId: ' ' }).ok).toBe(false)
  expect(api.applyRaceResult(s, { ...race, unlockClass: 'bogus' as api.SkierClass }).ok).toBe(false)
  const rich = { ...s, xp: Number.MAX_SAFE_INTEGER }
  expect(api.applyRaceResult(rich, race).ok).toBe(false)
  expect(api.applyRaceResult(funded, { ...race, prizeMoney: Number.MAX_SAFE_INTEGER }).ok).toBe(false)
  expect(api.train(rich, 'speed-1').ok).toBe(false)
})

it('shares three free sessions across abilities and leaves paid practice available', () => {
  expect(s.freeSessionsUsed).toBe(0)
  let skier = success(api.train(funded, 'speed-2')).skier
  expect(api.getFreeSessionsLeft(skier)).toBe(3)
  for (const id of ['speed-1', 'balance-1', 'turning-1'])
    skier = success(api.train(skier, id)).skier
  const before = structuredClone(skier)
  expect(api.train(skier, 'stamina-1')).toMatchObject({ ok: false, code: 'no-free-sessions' })
  expect(skier).toEqual(before)
  expect(success(api.train(skier, 'speed-2')).skier.freeSessionsUsed).toBe(3)
})

it('checks maxed abilities first without consuming practice', () => {
  for (const freeSessionsUsed of [0, 3]) {
    const skier = { ...s, freeSessionsUsed, baseAbilities: { ...s.baseAbilities, speed: 100 } }
    expect(api.train(skier, 'speed-1')).toMatchObject({ code: 'maxed' })
    expect(skier.freeSessionsUsed).toBe(freeSessionsUsed)
  }
})

it('gives equal stamina and strength bonuses at every pole tier', () => {
  for (const [tier, bonus] of [0, 3, 6, 10].entries()) {
    const id = 'poles-' + (tier + 1)
    const item = api.EQUIPMENT.find(item => item.id === id)!
    expect(item.description).toMatch(/stamina.*strength/)
    expect(item.bonuses).toEqual({ stamina: bonus, strength: bonus })
    expect(api.previewEquipment(s, id).delta).toMatchObject({ stamina: bonus, strength: bonus })
  }
  const bought = success(api.buyEquipment(funded, 'poles-2')).skier
  expect(api.getSkierControlProfile(bought).strength).toBe(0.13)
})

it('previews and awards strength for all drills and camp', () => {
  const skier = { ...s, money: 1800 }
  for (const [id, gain] of [['strength-1', 0.2], ['strength-2', 2], ['strength-3', 5], ['camp-4', 6]] as const) {
    const trained = success(api.train(skier, id)).skier
    const levelGain = id === 'camp-4' ? api.LEVEL_GAIN : 0
    expect(trained.baseAbilities.strength).toBe(10 + gain + levelGain)
    expect(api.previewTraining(skier, id).after).toEqual(trained.baseAbilities)
  }
})

it('can afford coaching after fifteen last-place finishes using free practice', () => {
  let skier = s
  for (let run = 1; run <= 15; run++) {
    expect(api.train(skier, 'strength-2')).toMatchObject({ code: 'insufficient-money' })
    const before = skier.baseAbilities.strength
    for (let i = 0; i < 3; i++) skier = success(api.train(skier, 'strength-1')).skier
    expect(api.getFreeSessionsLeft(skier)).toBe(0)
    expect(skier.baseAbilities.strength).toBeGreaterThan(before)
    skier = success(api.applyRaceResult(skier, { raceId: String(run), prizeMoney: 10, xp: 0 })).skier
    expect(api.getFreeSessionsLeft(skier)).toBe(3)
    expect(skier.money).toBe(run * 10)
  }
  expect(success(api.train(skier, 'strength-2')).skier).toMatchObject({ money: 0, baseAbilities: { strength: 21 } })
})

it('changes only appearance, preserving every race and leaving the input alone', () => {
  const original = success(api.applyRaceResult(funded, race)).skier
  const before = structuredClone(original)
  const look = { ...api.DEFAULT_LOOK, eyes: 'eyes-lashes' } as const
  expect(success(api.changeLook(original, look)).skier).toEqual({ ...before, look })
  expect(api.changeLook(original, { ...look, eyes: 'missing' } as unknown as api.Look)).toMatchObject({ code: 'invalid-look' })
  expect(original).toEqual(before)
})
