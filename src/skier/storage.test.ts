import { skierChecksum } from './checksum'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_LOOK, V4_KEY, createSkierStore, getFreeSessionsLeft, LEGACY_KEY, STORAGE_KEY, train, type SkierResult } from './index'

const store = createSkierStore(localStorage)
const raw = () => localStorage.getItem(STORAGE_KEY)
const put = (value: string) => localStorage.setItem(STORAGE_KEY, value)
const old = () => localStorage.getItem(LEGACY_KEY)
const putOld = (value: string) => localStorage.setItem(LEGACY_KEY, value)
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
  const [row] = JSON.parse(saved!).skiers
  put(JSON.stringify({ version: 5, skiers: [row, row] }))
  const reason = 'Duplicate skier ID.'
  expect(store.list()).toMatchObject({ skiers: [], damaged: [{ index: 0, reason }, { index: 1, reason }] })
  expect(store.removeDamaged(1).ok).toBe(true)
  expect(unwrap(store.get(a.id))).toEqual(a)
})

it.each(['bad', '{}', '{"version":1,"skiers":{}}', '{"version":6,"skiers":[]}',
  '{"version":1,"skiers":[1,2,3,4,5,6]}'].flatMap(value => [[value, STORAGE_KEY], [value, V4_KEY], [value, LEGACY_KEY]] as const),
)('protects %s in %s until explicit backup and reset', (value, key) => {
  localStorage.setItem(key, value)
  expect(store.list()).toMatchObject({ ok: false, code: value.includes('"version":6') ? 'newer-version' : 'corrupt-save' })
  expect(store.create('A').ok).toBe(false)
  expect(store.delete('A').ok).toBe(false)
  expect(Object.entries(localStorage)).toEqual([[key, value]])
  const reset = store.resetCorruptSave()
  if (!reset.ok) throw Error(reset.message)
  expect(localStorage.getItem(reset.backupKey)).toBe(value)
  expect(store.list()).toEqual({ ok: true, skiers: [], damaged: [] })
  expect(store.resetCorruptSave().ok).toBe(false)
  if (key !== STORAGE_KEY) expect(reset.backupKey).toBe(key)
})

it('preserves exact damaged entries, counts them and backs up before removal', () => {
  const bad = '{ "name": "A,]}", "n": [9007199254740993,{}] }'
  putOld(`{"version":1,"skiers":[${bad},null,4,false]}`)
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

it('restores practice only for a newly applied race, even with zero rewards', () => {
  const { id } = unwrap(store.create('A'))
  const race = { raceId: 'first', xp: 0, prizeMoney: 0 }
  const practice = () => unwrap(store.update(id, s => train(s, 'speed-1')))
  practice()
  expect(unwrap(store.recordRaceResult(id, race)).freeSessionsUsed).toBe(0)
  const trained = practice()
  expect(trained.freeSessionsUsed).toBe(1)
  const before = raw()
  expect(store.recordRaceResult(id, { ...race, raceId: 'bad', xp: -1 }).ok).toBe(false)
  for (const current of [store, createSkierStore(localStorage)]) {
    expect(unwrap(current.get(id))).toEqual(trained)
    expect(current.recordRaceResult(id, race)).toMatchObject({ applied: false, skier: trained })
    expect(raw()).toBe(before)
  }
})

const v1 = `{ "version":1, "skiers":[
  {"id":"a","name":"Ada","createdAt":42,"money":765,"xp":143,"unlockedClass":"advanced",
   "baseAbilities":{"speed":18.2,"turning":21,"balance":15,"stamina":11},"appliedRaceIds":["first","second"],
   "ownedEquipment":["skis-1","boots-1","poles-1","suit-1","helmet-1","skis-2"],
   "equipped":{"skis":"skis-2","boots":"boots-1","poles":"poles-1","suit":"suit-1","helmet":"helmet-1"}},
  { "name": "Lost", "xp": 9007199254740993 },
  {"id":"b","name":"Bea","createdAt":73,"money":30,"xp":12,"unlockedClass":"beginner",
   "baseAbilities":{"speed":11,"turning":13,"balance":12,"stamina":10},"appliedRaceIds":["last"],
   "ownedEquipment":["skis-1","boots-1","poles-1","suit-1","helmet-1"],
   "equipped":{"skis":"skis-1","boots":"boots-1","poles":"poles-1","suit":"suit-1","helmet":"helmet-1"}}
]} `

const v2 = `{"version":2,"skiers":[
  {"id":"a","name":"Al","createdAt":123,"money":65,"xp":111,"unlockedClass":"intermediate","freeSessionsUsed":2,
   "baseAbilities":{"speed":17.2,"turning":11,"balance":14,"stamina":13},"appliedRaceIds":["x","y"],
   "ownedEquipment":["skis-1","boots-1","poles-1","suit-1","helmet-1","poles-3"],
   "equipped":{"skis":"skis-1","boots":"boots-1","poles":"poles-3","suit":"suit-1","helmet":"helmet-1"}},
  { "id":"lost", "name":"Lost","createdAt":6,"money":0,"xp":0,"unlockedClass":"beginner","freeSessionsUsed":1,
   "baseAbilities":{"speed":11,"turning":13,"balance":12,"stamina":10,"strength":55},"appliedRaceIds":[],
   "ownedEquipment":["skis-1","boots-1","poles-1","suit-1","helmet-1"],
   "equipped":{"skis":"skis-1","boots":"boots-1","poles":"poles-1","suit":"suit-1","helmet":"helmet-1"} },
  {"id":"b","name":"Bo","createdAt":78,"money":8,"xp":5,"unlockedClass":"beginner","freeSessionsUsed":3,
   "baseAbilities":{"speed":11,"turning":13,"balance":12,"stamina":10},"appliedRaceIds":[],
   "ownedEquipment":["skis-1","boots-1","poles-1","suit-1","helmet-1"],
   "equipped":{"skis":"skis-1","boots":"boots-1","poles":"poles-1","suit":"suit-1","helmet":"helmet-1"}}
]}`

it.each([v1, v2])('upgrades both skiers once, preserving damaged text (fixture %#)', original => {
  putOld(original)
  const writes = vi.spyOn(Storage.prototype, 'setItem')
  const rows = JSON.parse(original).skiers
  const expected = [rows[0], rows[2]].map(row => ({
    ...row, look: DEFAULT_LOOK, freeSessionsUsed: row.freeSessionsUsed ?? 0, baseAbilities: { ...row.baseAbilities, strength: 10 },
  }))
  const bad = original.slice(original.indexOf('{ ', 1), original.indexOf(',\n  {"id":"b"'))
  expect(store.list()).toMatchObject({ skiers: expected, damaged: [{ index: 1, name: 'Lost' }] })
  for (const skier of expected) expect(unwrap(store.get(skier.id))).toEqual(skier)
  expect(writes).not.toHaveBeenCalled()
  expect(raw()).toBeNull()
  const added = unwrap(store.create('Cam'))
  expect(writes.mock.calls).toEqual([[STORAGE_KEY, raw()]])
  expect(old()).toBe(original)
  const saved = JSON.parse(raw()!)
  expect(saved.version).toBe(5)
  const sealed = (skier: unknown) => ({ skier, checksum: skierChecksum(skier, 5) })
  expect(saved.skiers).toEqual([sealed(expected[0]), rows[1], sealed(expected[1]), sealed(added)])
  expect(raw()).toContain(bad)
  expect(store.delete('a').ok).toBe(true)
  expect(raw()).toContain(bad)
  expect(store.list()).toMatchObject({ skiers: [expected[1], added], damaged: [{ index: 0 }] })
  expect(localStorage.length).toBe(2)
  expect(writes).toHaveBeenCalledTimes(2)
  const removed = store.removeDamaged(0)
  if (!removed.ok || !removed.backupKey) throw Error('Missing entry backup')
  expect(localStorage.getItem(removed.backupKey)).toBe(bad)
  expect(store.list()).toEqual({ ok: true, skiers: [expected[1], added], damaged: [] })
})

it.each([v1, v2])('leaves the original untouched if the first new write fails (fixture %#)', original => {
  putOld(original)
  const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw Error('quota') })
  expect(store.update('a', skier => train(skier, 'strength-1'))).toMatchObject({ code: 'save-failed' })
  expect(writes.mock.calls).toEqual([[STORAGE_KEY, expect.any(String)]])
  expect(raw()).toBeNull()
  expect(old()).toBe(original)
  expect(localStorage.length).toBe(1)
})

it('requires exactly five abilities in v3', () => {
  putOld(v2.replace('"version":2', '"version":3'))
  expect(store.list()).toMatchObject({ skiers: [{ id: 'lost' }], damaged: [{ index: 0 }, { index: 2 }] })
})

it.each([undefined, -1, 0.5, '1', 2 ** 53])('reports invalid v2 usage %s as damage', freeSessionsUsed => {
  const a = JSON.parse(v2).skiers[0]
  putOld(JSON.stringify({ version: 2, skiers: [{ ...a, freeSessionsUsed }] }))
  expect(store.list()).toMatchObject({ skiers: [], damaged: [{ index: 0 }] })
})

it('accepts counts above the current limit and clamps remaining sessions', () => {
  const a = unwrap(store.create('A'))
  unwrap(store.save({ ...a, freeSessionsUsed: Number.MAX_SAFE_INTEGER }))
  expect(getFreeSessionsLeft(unwrap(store.get(a.id)))).toBe(0)
})

it('skips notifications for unchanged, refused and failed saves', () => {
  const local = createSkierStore(localStorage)
  const skier = unwrap(local.create('Ada'))
  const listener = vi.fn()
  local.subscribe(listener)
  unwrap(local.save(skier))
  expect(local.save({ ...skier, money: -1 }).ok).toBe(false)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota') })
  expect(local.save({ ...skier, money: 1 })).toMatchObject({ code: 'save-failed' })
  expect(listener).not.toHaveBeenCalled()
})

it('isolates listener errors and allows unsubscribe during notification', () => {
  const local = createSkierStore(localStorage)
  const skier = unwrap(local.create('Ada'))
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})
  const error = Error('listener')
  const stop = local.subscribe(() => {
    stop()
    stop()
    throw error
  })
  const listener = vi.fn()
  local.subscribe(listener)
  const race = { raceId: 'run', xp: 100, prizeMoney: 200 }
  const saved = unwrap(local.recordRaceResult(skier.id, race))
  expect(report).toHaveBeenCalledWith(expect.any(String), error)
  expect(listener).toHaveBeenCalledWith(saved)
  unwrap(local.recordRaceResult(skier.id, race))
  expect(listener).toHaveBeenCalledTimes(1)
  unwrap(local.save({ ...saved, name: 'Bea' }))
  expect(listener).toHaveBeenCalledTimes(2)
  expect(report).toHaveBeenCalledTimes(1)
})
