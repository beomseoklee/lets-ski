import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSkierStore, STORAGE_KEY, train, type SkierResult } from './index'

const store = createSkierStore(localStorage)
const raw = () => localStorage.getItem(STORAGE_KEY)
const put = (value: string) => localStorage.setItem(STORAGE_KEY, value)
function unwrap(result: SkierResult) {
  if (!result.ok) throw Error(result.message)
  return result.skier
}
beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('imports lazily and handles blocked storage and missing randomUUID', async () => {
  vi.resetModules()
  vi.stubGlobal('window', undefined)
  const { skierStore } = await import('./index')
  expect(skierStore.list()).toMatchObject({ code: 'save-failed' })
  vi.stubGlobal('crypto', {})
  expect(unwrap(store.create('A')).id).toBeTruthy()
})

it('trims names, enforces five slots, deletes and reloads', () => {
  for (const name of [' ', 'a'.repeat(21)]) expect(store.create(name).ok).toBe(false)
  const skier = unwrap(store.create('  Ada  '))
  expect(skier.name).toBe('Ada')
  for (let i = 0; i < 4; i++) unwrap(store.create('B'))
  expect(store.create('C')).toMatchObject({ code: 'slots-full' })
  const other = createSkierStore(localStorage)
  expect(unwrap(other.get(skier.id))).toEqual(skier)
  expect(other.delete(skier.id).ok).toBe(true)
  expect(store.save(skier).ok).toBe(false)
  expect(store.get(skier.id).ok).toBe(false)
  expect(store.create('C').ok).toBe(true)
})

it('uses latest data across stores and applies a run only once', () => {
  const a = unwrap(store.create('A'))
  const other = createSkierStore(localStorage)
  const b = unwrap(other.create('B'))
  unwrap(store.save({ ...a, money: 800 }))
  expect(unwrap(other.update(a.id, s => train(s, 'speed-2'))).money).toBe(650)
  expect(unwrap(store.get(b.id))).toEqual(b)
  const result = { raceId: 'run', xp: 100, prizeMoney: 200 }
  expect(store.recordRaceResult(a.id, result)).toMatchObject({ applied: true, levelsGained: 1 })
  const saved = raw()
  expect(store.save(a)).toMatchObject({ code: 'invalid-skier' })
  expect(createSkierStore(localStorage).recordRaceResult(a.id, result)).toMatchObject({
    applied: false, levelsGained: 0, skier: { money: 850, xp: 115 },
  })
  expect(raw()).toBe(saved)
})

it('rejects invalid skier fields and detects duplicate IDs', () => {
  const a = unwrap(store.create('A'))
  const saved = raw()
  for (const patch of [
    { xp: 0.1 }, { money: -1 }, { createdAt: NaN }, { unlockedClass: 'invalid' },
    { equipped: { ...a.equipped, skis: 'boots-1' } }, { equipped: { ...a.equipped, skis: 'skis-4' } },
    { ownedEquipment: [...a.ownedEquipment, 'unknown'] }, { appliedRaceIds: ['x', 'x'] },
    { baseAbilities: { ...a.baseAbilities, speed: 101 } },
  ]) expect(store.save({ ...a, ...patch } as typeof a).ok).toBe(false)
  expect(raw()).toBe(saved)
  put(JSON.stringify({ version: 1, skiers: [a, a] }))
  expect(store.list()).toMatchObject({ skiers: [], damaged: [{ index: 0 }, { index: 1 }] })
})

it.each(['bad', '{}', '{"version":1,"skiers":{}}', '{"version":2,"skiers":[]}',
  '{"version":1,"skiers":[1,2,3,4,5,6]}'])('protects %s until explicit backup and reset', value => {
  put(value)
  expect(store.list()).toMatchObject({ ok: false, code: value.includes('"version":2') ? 'newer-version' : 'corrupt-save' })
  expect(store.create('A').ok).toBe(false)
  expect(store.delete('A').ok).toBe(false)
  expect(raw()).toBe(value)
  const reset = store.resetCorruptSave()
  if (!reset.ok) throw Error(reset.message)
  expect(localStorage.getItem(reset.backupKey)).toBe(value)
  expect(store.list()).toEqual({ ok: true, skiers: [], damaged: [] })
  expect(store.resetCorruptSave().ok).toBe(false)
})

it('preserves exact damaged entries, counts them and backs up before removal', () => {
  const bad = '{ "name": "A,]}", "n": [9007199254740993,{}] }'
  put(`{"version":1,"skiers":[${bad},null,4,false]}`)
  const a = unwrap(store.create('A'))
  unwrap(store.save({ ...a, money: 1 }))
  expect(raw()).toContain(bad)
  expect(store.create('B')).toMatchObject({ code: 'slots-full' })
  const list = store.list()
  if (!list.ok) throw Error(list.message)
  expect(list.damaged[0]).toMatchObject({ name: 'A,]}', index: 0 })
  expect(list.skiers).toHaveLength(1)
  expect(store.removeDamaged(4).ok).toBe(false)
  const removed = store.removeDamaged(0)
  if (!removed.ok || !removed.backupKey) throw Error('Missing backup')
  expect(localStorage.getItem(removed.backupKey)).toBe(bad)
  expect(store.create('B').ok).toBe(true)
})

it('leaves primary data intact on quota and backup errors', () => {
  const a = unwrap(store.create('A'))
  const saved = raw()
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota') })
  expect(store.delete(a.id)).toMatchObject({ code: 'save-failed' })
  expect(raw()).toBe(saved)
  spy.mockRestore()
  put('broken')
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota') })
  expect(store.resetCorruptSave()).toMatchObject({ code: 'save-failed' })
  expect(raw()).toBe('broken')
})
