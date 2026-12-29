import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { skierChecksum } from './checksum'
import { buyEquipment, createSkierStore, equip, MAX_IMPORT_BYTES, SEALED_KEY, STORAGE_KEY, train, type ImportPlan, type Result, type Skier } from './index'

const store = createSkierStore(localStorage)
const raw = () => localStorage.getItem(STORAGE_KEY)!
const put = (value: unknown) => localStorage.setItem(STORAGE_KEY, typeof value === 'string' ? value : JSON.stringify(value))
function ok<T>(result: Result<T>) {
  if (!result.ok) throw Error(result.message)
  return result
}
const make = (name: string, patch: Partial<Skier> = {}) =>
  ok(store.save({ ...ok(store.create(name)).skier, money: 5000, ...patch })).skier
const backups = () => Object.keys(localStorage).filter(key => key.includes('.backup.'))
const plan = (text: string): ImportPlan => ok(store.previewImport(text)).plan
beforeEach(() => localStorage.clear())
afterEach(() => { vi.restoreAllMocks() })

type Row = { skier: Skier, checksum?: string }
const edits: [string, (row: Row) => void][] = [
  ['money', row => { row.skier.money = 999999 }],
  ['an ability', row => { row.skier.baseAbilities.speed = 99 }],
  ['owned gear', row => { row.skier.ownedEquipment.push('skis-4') }],
  ['worn gear', row => { row.skier.equipped.skis = 'skis-2' }],
  ['class', row => { row.skier.unlockedClass = 'master' }],
  ['an extra field', row => { Object.assign(row.skier, { cheat: 1 }) }],
  ['race history', row => { row.skier.appliedRaceIds = [] }],
  ['the id', row => { row.skier.id = 'copy' }],
  ['a missing checksum', row => { delete row.checksum }],
  ['a wrong checksum', row => { row.checksum = '0'.repeat(64) }],
  ['a field out of range with a valid checksum', row => {
    row.skier.baseAbilities.speed = 101
    row.checksum = skierChecksum(row.skier, 4)
  }],
]
it.each(edits)('blocks only the edited skier in a save and the whole file: %s', (_, edit) => {
  const cheat = make('Cheat', { appliedRaceIds: ['won'], ownedEquipment: ['skis-1', 'boots-1', 'poles-1', 'suit-1', 'helmet-1', 'skis-2'] })
  const honest = make('Honest')
  const file = JSON.parse(ok(store.exportAll()).text)
  const save = JSON.parse(raw())
  edit(file.skiers[0])
  edit(save.skiers[0])
  put(save)
  const edited = JSON.stringify(save.skiers[0])

  expect(store.list()).toMatchObject({ skiers: [honest], damaged: [{ index: 0, name: 'Cheat', reason: expect.stringContaining('changed or damaged') }] })
  if (save.skiers[0].skier.id === cheat.id) {
    for (const result of [store.get(cheat.id), store.exportSkier(cheat.id), store.update(cheat.id, s => train(s, 'speed-1'))])
      expect(result).toMatchObject({ ok: false, code: 'damaged' })
  }
  expect(ok(store.exportAll())).toMatchObject({ count: 1, skipped: 1 })
  ok(store.update(honest.id, s => train(s, 'speed-2')))
  expect(raw()).toContain(edited)

  const before = raw()
  expect(store.previewImport(JSON.stringify(file))).toMatchObject({ ok: false, code: 'damaged-file' })
  expect(raw()).toBe(before)
})

it('rejects checksums swapped between skiers', () => {
  make('A')
  make('B')
  const save = JSON.parse(raw())
  const [a, b] = save.skiers
  ;[a.checksum, b.checksum] = [b.checksum, a.checksum]
  put(save)
  expect(store.list()).toMatchObject({ skiers: [], damaged: [{ index: 0 }, { index: 1 }] })
  expect(store.exportAll()).toMatchObject({ code: 'nothing-to-export' })
})

it('does not let a damaged copy block a healthy skier with the same id', () => {
  const a = make('A')
  const save = JSON.parse(raw())
  save.skiers.push({ skier: { ...a, money: 1 }, checksum: 'x' })
  put(save)
  expect(store.list()).toMatchObject({ skiers: [a], damaged: [{ index: 1, id: a.id }] })
  expect(ok(store.get(a.id)).skier).toEqual(a)
})

it('survives absurdly nested extra data without losing other skiers', () => {
  const a = make('A')
  const deep = '['.repeat(20000) + ']'.repeat(20000)
  const row = JSON.stringify({ skier: { ...a, id: 'deep' }, checksum: '0'.repeat(64) }).replace('"name"', `"x":${deep},"name"`)
  put(raw().replace(/\]\}$/, `,${row}]}`))
  expect(store.list()).toMatchObject({ skiers: [a], damaged: [{ index: 1 }] })
})

it('does not accept an old version number once checksums exist', () => {
  const a = make('A')
  const b = make('B')
  const save = JSON.parse(raw())
  put({ version: 3, skiers: [{ ...a, money: 999999 }, save.skiers[1]] })
  expect(store.list()).toMatchObject({ skiers: [b], damaged: [{ index: 0, id: a.id }] })
  ok(store.upgrade())
  expect(JSON.parse(raw())).toMatchObject({ version: 4, skiers: [{ money: 999999 }, save.skiers[1]] })
  expect(store.list()).toMatchObject({ skiers: [b], damaged: [{ index: 0 }] })
})

// Older saves as those versions wrote them.
const v3 = (skiers: Skier[]) => `{ "version": 3, "skiers": ${JSON.stringify(skiers)} }`
function old(version: number, patch: Partial<Skier> = {}) {
  const skier = make('Old', { money: 777, xp: 143, unlockedClass: 'advanced', freeSessionsUsed: 2, appliedRaceIds: ['r1', 'r2'],
    ownedEquipment: ['skis-1', 'boots-1', 'poles-1', 'suit-1', 'helmet-1', 'poles-3'], ...patch })
  localStorage.clear()
  const { strength, ...four } = skier.baseAbilities
  const { freeSessionsUsed, ...rest } = skier
  const row = version === 3 ? skier
    : { ...rest, baseAbilities: four, ...(version === 2 ? { freeSessionsUsed } : {}) }
  return { skier: version === 1 ? { ...skier, freeSessionsUsed: 0 } : skier,
    text: `{ "version": ${version}, "skiers": [${JSON.stringify(row)}] } ` }
}
it.each([1, 2, 3])('upgrades version %i with nothing lost and one exact backup', version => {
  const { skier, text } = old(version)
  put(text)
  expect(store.list()).toEqual({ ok: true, skiers: [skier], damaged: [] })
  expect(raw()).toBe(text)
  expect(store.upgrade()).toEqual({ ok: true, upgraded: true })
  expect(JSON.parse(raw())).toEqual({ version: 4, skiers: [{ skier, checksum: skierChecksum(skier, 4) }] })
  expect(backups()).toHaveLength(1)
  expect(localStorage.getItem(backups()[0]!)).toBe(text)
  expect(localStorage.getItem(SEALED_KEY)).not.toBeNull()
  expect(store.upgrade()).toEqual({ ok: true, upgraded: false })
  expect(backups()).toHaveLength(1)
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
})

it('keeps version 3 damage and duplicates recoverable through the upgrade', () => {
  const { skier } = old(3)
  put(JSON.stringify({ version: 3, skiers: [{ ...skier, id: 'x' }, skier, skier], legacyDamage: [0] }))
  ok(store.upgrade())
  expect(store.list()).toMatchObject({ skiers: [], damaged: [{ index: 0, id: 'x' }, { index: 1 }, { index: 2 }] })
  ok(store.removeDamaged(2))
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
})

it('keeps playing and never piles up backups when the upgrade cannot be saved', () => {
  const { skier, text } = old(3)
  put(text)
  const real = Storage.prototype.setItem
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === STORAGE_KEY) throw Error('quota')
    real.call(this, key, value)
  })
  for (let i = 0; i < 3; i++) expect(store.upgrade()).toMatchObject({ code: 'save-failed' })
  expect(raw()).toBe(text)
  expect(backups()).toHaveLength(1)
  expect(localStorage.getItem(SEALED_KEY)).toBeNull()
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
  spy.mockRestore()
  expect(store.upgrade()).toEqual({ ok: true, upgraded: true })
  expect(backups()).toHaveLength(1)
})

it('retries a marker that could not be written', () => {
  const { text } = old(3)
  put(text)
  const real = Storage.prototype.setItem
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === SEALED_KEY) throw Error('quota')
    real.call(this, key, value)
  })
  expect(store.upgrade()).toEqual({ ok: true, upgraded: true })
  expect(localStorage.getItem(SEALED_KEY)).toBeNull()
  spy.mockRestore()
  ok(store.upgrade())
  expect(localStorage.getItem(SEALED_KEY)).not.toBeNull()
})

it.each([null, 'broken', '{"version":5}'])('upgrade leaves %s alone', value => {
  if (value !== null) put(value)
  store.upgrade()
  expect(Object.values(localStorage)).toEqual(value === null ? [] : [value])
})

it('saves training, buying, switching gear and races with a checksum that survives export and import', () => {
  const { id } = make('Ada')
  const race = { raceId: 'run', prizeMoney: 300, xp: 50 }
  const steps = [
    () => store.update(id, s => train(s, 'speed-2')), () => store.update(id, s => buyEquipment(s, 'skis-2')),
    () => store.update(id, s => equip(s, 'skis-1')), () => store.recordRaceResult(id, race),
  ]
  for (const step of steps) {
    const { skier } = ok(step() as Result<{ skier: Skier }>)
    expect(createSkierStore(localStorage).list()).toEqual({ ok: true, skiers: [skier], damaged: [] })
  }
  const saved = ok(store.get(id)).skier
  const { text } = ok(store.exportSkier(id))
  localStorage.clear()
  ok(store.importSkiers(plan(text), false))
  expect(ok(createSkierStore(localStorage).get(id)).skier).toEqual(saved)
  expect(store.recordRaceResult(id, race)).toMatchObject({ applied: false, skier: { money: saved.money } })
})

it('writes a readable, clearly named file without other browser data', () => {
  localStorage.setItem('lets-ski:muted', '1')
  vi.useFakeTimers({ now: new Date(2026, 0, 5, 23, 59) })
  try {
    const kim = make('김 민지 / <b>')
    make('..')
    const one = ok(store.exportSkier(kim.id))
    expect(one).toMatchObject({ filename: 'lets-ski-김-민지-b-2026-01-05.json', count: 1, skipped: 0 })
    expect(JSON.parse(one.text)).toEqual({ format: 'lets-ski-skiers', version: 4, skiers: [{ skier: kim, checksum: skierChecksum(kim, 4) }] })
    expect(one.text).toContain('\n  "version": 4')
    expect(one.text).not.toContain('muted')
    expect(ok(store.exportAll())).toMatchObject({ filename: 'lets-ski-all-skiers-2026-01-05.json', count: 2 })
    const list = ok(store.list())
    expect(ok(store.exportSkier(list.skiers[1]!.id)).filename).toBe('lets-ski-skier-2026-01-05.json')
  } finally { vi.useRealTimers() }
})

it('refuses wrong, older, newer, oversized and malformed files without changing anything', () => {
  make('A')
  const file = JSON.parse(ok(store.exportAll()).text)
  const before = JSON.stringify(localStorage)
  for (const [value, code] of [
    ['', 'not-skier-file'], ['{', 'not-skier-file'], ['[]', 'not-skier-file'], ['{"version":4,"skiers":[]}', 'not-skier-file'],
    [raw(), 'not-skier-file'], [{ ...file, version: 5 }, 'newer-file'], [{ ...file, version: 3 }, 'damaged-file'],
    [{ ...file, version: '4' }, 'damaged-file'], [{ ...file, extra: 1 }, 'damaged-file'], [{ ...file, skiers: [] }, 'damaged-file'],
    [{ ...file, skiers: Array(6).fill(file.skiers[0]) }, 'damaged-file'], [{ ...file, skiers: [file.skiers[0], file.skiers[0]] }, 'damaged-file'],
    [{ ...file, skiers: [null] }, 'damaged-file'], [' '.repeat(MAX_IMPORT_BYTES + 1), 'file-too-large'],
    ['é'.repeat(MAX_IMPORT_BYTES / 2 + 1), 'file-too-large'],
  ] as const) expect(store.previewImport(typeof value === 'string' ? value : JSON.stringify(value))).toMatchObject({ ok: false, code })
  expect(JSON.stringify(localStorage)).toBe(before)
})

it('replaces only when confirmed, keeps the slot and never forgets a paid race', () => {
  const a = make('A')
  const b = make('B')
  const text = ok(store.exportSkier(a.id)).text
  ok(store.recordRaceResult(a.id, { raceId: 'later', prizeMoney: 100, xp: 0 }))
  const listener = vi.fn()
  store.subscribe(listener)
  const checked = plan(text)
  expect(checked).toMatchObject({ items: [{ incoming: { money: 5000 }, existing: { money: 5100 } }], needed: 0, fits: true })
  const before = raw()
  expect(store.importSkiers(checked, false)).toMatchObject({ code: 'replace-needed' })
  expect(raw()).toBe(before)
  ok(store.importSkiers(checked, true))
  const restored = { ...a, appliedRaceIds: ['later'] }
  expect(ok(store.list()).skiers).toEqual([restored, b])
  expect(listener.mock.calls).toEqual([[restored]])
  expect(store.recordRaceResult(a.id, { raceId: 'later', prizeMoney: 100, xp: 0 })).toMatchObject({ applied: false })
})

it('adds several skiers with one write, or none', () => {
  const names = ['A', 'B', 'C']
  names.forEach(name => make(name))
  const { text } = ok(store.exportAll())
  localStorage.clear()
  for (let i = 0; i < 3; i++) make('Local')
  const before = raw()
  expect(plan(text)).toMatchObject({ needed: 3, free: 2, fits: false })
  expect(store.importSkiers(plan(text), true)).toMatchObject({ code: 'slots-full' })
  expect(raw()).toBe(before)
  ok(store.delete(ok(store.list()).skiers[0]!.id))
  const writes = vi.spyOn(Storage.prototype, 'setItem')
  writes.mockImplementationOnce(() => { throw Error('quota') })
  const now = raw()
  expect(store.importSkiers(plan(text), false)).toMatchObject({ code: 'save-failed' })
  expect(raw()).toBe(now)
  writes.mockClear()
  ok(store.importSkiers(plan(text), false))
  expect(writes).toHaveBeenCalledTimes(1)
  expect(ok(store.list()).skiers.map(skier => skier.name)).toEqual(['Local', 'Local', ...names])
})

it('refuses a stale preview and rechecks the file text', () => {
  const a = make('A')
  const { text } = ok(store.exportSkier(a.id))
  const stale = plan(text)
  ok(store.update(a.id, s => train(s, 'speed-2')))
  expect(store.importSkiers(stale, true)).toMatchObject({ code: 'save-changed' })
  const forged = plan(text)
  expect(store.importSkiers({ ...forged, text: text.replace('5000', '9999') }, true)).toMatchObject({ code: 'damaged-file' })
})

it('imports beside a damaged entry with the same id, and into a save that is not upgraded yet', () => {
  const a = make('A')
  const { text } = ok(store.exportSkier(a.id))
  put(raw().replace('5000', '9999'))
  ok(store.importSkiers(plan(text), false))
  expect(store.list()).toMatchObject({ skiers: [a], damaged: [{ index: 0, id: a.id }] })
  localStorage.clear()
  const legacy = v3([{ ...a, id: 'legacy' }])
  put(legacy)
  ok(store.importSkiers(plan(text), false))
  expect(ok(store.list()).skiers.map(skier => skier.id)).toEqual(['legacy', a.id])
  expect(localStorage.getItem(backups()[0]!)).toBe(legacy)
})
