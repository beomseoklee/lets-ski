import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { damage } from './record'
import { skierChecksum } from './checksum'
import { V4_KEY, DEFAULT_LOOK, changeLook, buyEquipment, createSkierStore, equip, MAX_IMPORT_BYTES, LEGACY_KEY, STORAGE_KEY, train, type ImportPlan, type Result, type Skier } from './index'

const store = createSkierStore(localStorage)
const raw = () => localStorage.getItem(STORAGE_KEY)!
const put = (value: unknown) => localStorage.setItem(STORAGE_KEY, typeof value === 'string' ? value : JSON.stringify(value))
function ok<T>(result: Result<T>) {
  if (!result.ok) throw Error(result.message)
  return result
}
const make = (name: string, patch: Partial<Skier> = {}) =>
  ok(store.save({ ...ok(store.create(name)).skier, money: 5000, ...patch })).skier
const plan = (text: string): ImportPlan => ok(store.previewImport(text)).plan
beforeEach(() => localStorage.clear())
afterEach(() => { vi.restoreAllMocks() })

type Row = { skier: Skier, checksum?: string }
const edits: [string, (row: Row) => void][] = [
  ['look', row => { row.skier.look.hair = 'hair-curly' }],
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
    row.checksum = skierChecksum(row.skier, 5)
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

it('refuses a relabeled save under the new key', () => {
  const a = make('A')
  const save = JSON.parse(raw())
  for (const version of [1, 2, 3, 4]) {
    put({ version, skiers: [{ ...a, money: 999999 }] })
    expect(store.list()).toMatchObject({ skiers: [], damaged: [{ index: 0, id: a.id, reason: expect.stringContaining('changed') }] })
    expect(store.upgrade()).toEqual({ ok: true, upgraded: false })
    expect(store.get(a.id)).toMatchObject({ code: 'damaged' })
    put({ ...save, version })
    expect(store.get(a.id)).toMatchObject({ code: 'damaged' })
  }
})

// Older saves as those versions wrote them.
const v3 = (skiers: Skier[]) => `{ "version": 3, "skiers": ${JSON.stringify(skiers)} }`
function old(version: number, patch: Partial<Skier> = {}) {
  const skier = make('Old', { money: 777, xp: 143, unlockedClass: 'advanced', freeSessionsUsed: 2, appliedRaceIds: ['r1', 'r2'],
    ownedEquipment: ['skis-1', 'boots-1', 'poles-1', 'suit-1', 'helmet-1', 'poles-3'], ...patch })
  localStorage.clear()
  const { strength, ...four } = skier.baseAbilities
  const { look, ...prior } = skier
  const { freeSessionsUsed, ...rest } = prior
  const row = version === 3 ? prior
    : { ...rest, baseAbilities: four, ...(version === 2 ? { freeSessionsUsed } : {}) }
  return { skier: version === 1 ? { ...skier, freeSessionsUsed: 0 } : skier,
    text: `{ "version": ${version}, "skiers": [${JSON.stringify(row)}] } ` }
}
const legacy = () => localStorage.getItem(LEGACY_KEY)
const putOld = (text: string) => localStorage.setItem(LEGACY_KEY, text)
it.each([1, 2, 3])('upgrades version %i with nothing lost and leaves the old save as it was', version => {
  const { skier, text } = old(version)
  putOld(text)
  expect(store.list()).toEqual({ ok: true, skiers: [skier], damaged: [] })
  expect(Object.keys(localStorage)).toEqual([LEGACY_KEY])
  expect(store.upgrade()).toEqual({ ok: true, upgraded: true })
  expect(JSON.parse(raw())).toEqual({ version: 5, skiers: [{ skier, checksum: skierChecksum(skier, 5) }] })
  expect(legacy()).toBe(text)
  expect(store.upgrade()).toEqual({ ok: true, upgraded: false })
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
  expect(Object.keys(localStorage).sort()).toEqual([STORAGE_KEY, LEGACY_KEY])
})

it('never writes the old save, whatever happens in the new one', () => {
  const { skier, text } = old(3, { money: 5000 })
  putOld(text)
  const same = () => expect(legacy()).toBe(text)
  ok(store.upgrade())
  const file = ok(store.exportAll()).text
  for (const step of [
    () => store.update(skier.id, s => train(s, 'speed-2')), () => store.update(skier.id, s => buyEquipment(s, 'skis-2')),
    () => store.recordRaceResult(skier.id, { raceId: 'new', prizeMoney: 10, xp: 1 }),
    () => store.update(skier.id, s => changeLook(s, { ...s.look, hair: 'hair-long' })),
    () => store.importSkiers(plan(file), true), () => store.delete(skier.id),
  ]) {
    ok(step() as Result<object>)
    same()
  }
  put('broken')
  ok(store.resetCorruptSave())
  same()
  expect(store.list()).toEqual({ ok: true, skiers: [], damaged: [] })
})

it('ignores later progress in an older game and migrates again only without the new save', () => {
  const { skier, text } = old(3)
  putOld(text)
  ok(store.upgrade())
  const current = ok(store.update(skier.id, s => train(s, 'speed-2'))).skier
  const before = raw()
  const later = JSON.stringify({ version: 3, skiers: [{ ...skier, id: 'older-game', money: 42 }] })
  for (const value of [later, 'broken']) {
    putOld(value)
    ok(store.upgrade())
    expect(raw()).toBe(before)
    expect(store.list()).toEqual({ ok: true, skiers: [current], damaged: [] })
  }
  putOld(later)
  localStorage.removeItem(STORAGE_KEY)
  ok(store.upgrade())
  expect(ok(store.list()).skiers).toMatchObject([{ id: 'older-game', money: 42 }])
})

it('does not bring old skiers back after every skier is deleted', () => {
  const { skier, text } = old(3)
  putOld(text)
  ok(store.delete(skier.id))
  expect(JSON.parse(raw())).toEqual({ version: 5, skiers: [] })
  ok(store.upgrade())
  expect(store.list()).toEqual({ ok: true, skiers: [], damaged: [] })
  expect(legacy()).toBe(text)
})

it('keeps version 3 damage and duplicates recoverable through the upgrade', () => {
  const { skier } = old(3)
  putOld(JSON.stringify({ version: 3, skiers: [{ ...skier, id: 'x' }, skier, skier], legacyDamage: [0] }))
  ok(store.upgrade())
  expect(store.list()).toMatchObject({ skiers: [], damaged: [{ index: 0, id: 'x' }, { index: 1 }, { index: 2 }] })
  ok(store.removeDamaged(2))
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
})

it('keeps playing from the old save when the upgrade cannot be written', () => {
  const { skier, text } = old(3)
  putOld(text)
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota') })
  for (let i = 0; i < 3; i++) expect(store.upgrade()).toMatchObject({ code: 'save-failed' })
  expect(Object.entries(localStorage)).toEqual([[LEGACY_KEY, text]])
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
  spy.mockRestore()
  expect(store.upgrade()).toEqual({ ok: true, upgraded: true })
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
})

it.each([STORAGE_KEY, LEGACY_KEY].flatMap(key => ['broken', '{"version":5}'].map(value => [key, value] as const)))(
  'upgrade leaves %s alone when it holds %s', (key, value) => {
    localStorage.setItem(key, value)
    store.upgrade()
    expect(Object.entries(localStorage)).toEqual([[key, value]])
  })

it('upgrade writes nothing without a save', () => {
  store.upgrade()
  expect(localStorage.length).toBe(0)
})

it('saves training, buying, switching gear and races with a checksum that survives export and import', () => {
  const { id } = make('Ada')
  const race = { raceId: 'run', prizeMoney: 300, xp: 50 }
  const steps = [
    () => store.update(id, s => train(s, 'speed-2')), () => store.update(id, s => buyEquipment(s, 'skis-2')),
    () => store.update(id, s => changeLook(s, { ...s.look, hair: 'hair-bob' })),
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
    expect(JSON.parse(one.text)).toEqual({ format: 'lets-ski-skiers', version: 5, skiers: [{ skier: kim, checksum: skierChecksum(kim, 5) }] })
    expect(one.text).toContain('\n  "version": 5')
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
    [raw(), 'not-skier-file'], [{ ...file, version: 6 }, 'newer-file'], [{ ...file, version: 3 }, 'damaged-file'],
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
  const text3 = v3([{ ...a, id: 'legacy' }])
  putOld(text3)
  ok(store.importSkiers(plan(text), false))
  expect(ok(store.list()).skiers.map(skier => skier.id)).toEqual(['legacy', a.id])
  expect(legacy()).toBe(text3)
})

const v4Row = (skier: Skier) => {
  const { look, ...prior } = skier
  return { skier: prior, checksum: skierChecksum(prior, 4) }
}

it('upgrades only intact v4 rows, keeping both older keys and damaged text through later writes', () => {
  const { skier, text } = old(3, { money: 5000 })
  putOld(text)
  const edited = v4Row({ ...skier, id: 'edited' })
  edited.skier.money++
  const bad = JSON.stringify(edited, null, 2)
  const original = `{"version":4,"skiers":[${bad},${JSON.stringify(v4Row(skier))}]} `
  localStorage.setItem(V4_KEY, original)
  const unchanged = () => {
    expect(localStorage.getItem(V4_KEY)).toBe(original)
    expect(legacy()).toBe(text)
  }
  expect(ok(store.upgrade()).upgraded).toBe(true)
  unchanged()
  expect(ok(store.get(skier.id)).skier).toEqual({ ...skier, look: DEFAULT_LOOK })
  expect(JSON.parse(raw()).skiers[1]).toEqual({ skier, checksum: skierChecksum(skier, 5) })
  const file = ok(store.exportAll()).text
  for (const step of [
    () => store.update(skier.id, s => train(s, 'strength-2')),
    () => store.update(skier.id, s => buyEquipment(s, 'skis-2')),
    () => store.recordRaceResult(skier.id, { raceId: 'new', xp: 10, prizeMoney: 5 }),
    () => store.update(skier.id, s => changeLook(s, { ...s.look, eyes: 'eyes-wide' })),
    () => store.importSkiers(plan(file), true),
  ]) {
    expect(raw()).toContain(bad)
    expect(store.get('edited')).toMatchObject({ code: 'damaged' })
    ok(step() as Result<object>)
    unchanged()
  }
  expect(raw()).toContain(bad)
  expect(store.get('edited')).toMatchObject({ code: 'damaged' })
  const before = raw()
  localStorage.setItem(V4_KEY, JSON.stringify({ version: 4, skiers: [v4Row({ ...skier, money: 30 })] }))
  putOld(JSON.stringify({ version: 3, skiers: [] }))
  expect(ok(store.upgrade()).upgraded).toBe(false)
  expect(raw()).toBe(before)
  expect(ok(store.get(skier.id)).skier.appliedRaceIds).toContain('new')
  for (const key of [V4_KEY, LEGACY_KEY]) localStorage.setItem(key, 'broken')
  expect(ok(store.upgrade()).upgraded).toBe(false)
  expect(raw()).toBe(before)
  ok(store.update(skier.id, s => train(s, 'speed-1')))
  putOld(text)
  localStorage.setItem(V4_KEY, original)
  localStorage.removeItem(STORAGE_KEY)
  expect(ok(store.upgrade()).upgraded).toBe(true)
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
  put('broken')
  ok(store.resetCorruptSave())
  unchanged()
})

it('takes the first existing key even when empty, unreadable or under the wrong version', () => {
  const { skier, text } = old(3)
  putOld(text)
  for (const version of [1, 2, 3]) {
    localStorage.setItem(V4_KEY, JSON.stringify({ version, skiers: [v4Row(skier)] }))
    expect(store.get(skier.id)).toMatchObject({ code: 'damaged' })
  }
  localStorage.setItem(V4_KEY, '{"version":5,"skiers":[]}')
  expect(store.list()).toMatchObject({ code: 'newer-version' })
  localStorage.setItem(V4_KEY, '')
  expect(store.list()).toMatchObject({ code: 'corrupt-save' })
  expect(ok(store.resetCorruptSave()).backupKey).toBe(V4_KEY)
  expect(localStorage.getItem(V4_KEY)).toBe('')
  expect(JSON.parse(raw())).toEqual({ version: 5, skiers: [] })
  expect(legacy()).toBe(text)
  put('')
  expect(store.list()).toMatchObject({ code: 'corrupt-save' })
})

it('checks the file version before adding a default look to a v4 skier', () => {
  const skier = make('Ada', { appliedRaceIds: ['race'] })
  const current = JSON.parse(ok(store.exportAll()).text)
  const row = v4Row(skier)
  const prior = { ...current, version: 4, skiers: [row] }
  localStorage.clear()
  for (const file of [{ ...current, version: 4 }, { ...prior, version: 5 }])
    expect(store.previewImport(JSON.stringify(file))).toMatchObject({ code: 'damaged-file' })
  expect(ok(store.importSkiers(plan(JSON.stringify(prior)), false)).skiers).toEqual([skier])
  row.skier.money++
  expect(store.previewImport(JSON.stringify(prior))).toMatchObject({ code: 'damaged-file' })
})

it('refuses malformed looks even when checksums match', () => {
  const skier = make('Ada')
  const { skin, ...missing } = DEFAULT_LOOK
  for (const look of [undefined, null, missing, { ...DEFAULT_LOOK, nose: skin }, { ...DEFAULT_LOOK, hat: skin }]) {
    const data = JSON.parse(JSON.stringify({ ...skier, look }))
    const save = { version: 5, skiers: [{ skier: data, checksum: skierChecksum(data, 5) }] }
    put(save)
    expect(store.get(skier.id)).toMatchObject({ code: 'damaged' })
    expect(store.previewImport(JSON.stringify({ format: 'lets-ski-skiers', ...save }))).toMatchObject({ code: 'damaged-file' })
  }
})

it('keeps a misplaced v5 row flagged even after copying it verbatim from the v4 key', () => {
  const skier = make('Ada')
  const row = JSON.stringify(JSON.parse(raw()).skiers[0], null, 2)
  localStorage.clear()
  localStorage.setItem(V4_KEY, `{"version":4,"skiers":[null,${row}]}`)
  expect(store.get(skier.id)).toMatchObject({ code: 'damaged' })
  ok(store.upgrade())
  expect(store.get(skier.id)).toMatchObject({ code: 'damaged' })
  ok(store.removeDamaged(0))
  ok(store.create('Bea'))
  expect(raw()).toContain(row)
  expect(store.get(skier.id)).toMatchObject({ code: 'damaged' })
})

it('keeps Olympic through later races, edits, export and replacement', () => {
  const master = make('Ada', { unlockedClass: 'master' })
  const { id } = master
  const before = raw()
  expect(before).toBe(JSON.stringify({ version: 5, skiers: [{ skier: master, checksum: skierChecksum(master, 5) }] }))
  const race = { xp: 1, prizeMoney: 10 }
  const winner = ok(store.recordRaceResult(id, { ...race, raceId: 'win', unlockClass: 'olympic' })).skier
  expect(winner.unlockedClass).toBe('olympic')
  expect(JSON.stringify(ok(store.get(id)).skier)).toBe(JSON.stringify(winner))
  ok(store.recordRaceResult(id, { ...race, raceId: 'lower', unlockClass: 'master' }))
  ok(store.recordRaceResult(id, { ...race, raceId: 'none' }))
  ok(store.update(id, s => train(s, 'speed-1')))
  ok(store.update(id, s => buyEquipment(s, 'skis-2')))
  ok(store.update(id, s => changeLook(s, { ...s.look, hair: 'hair-long' })))
  const saved = ok(store.get(id)).skier
  expect(saved.unlockedClass).toBe('olympic')
  const skier = { ...saved, unlockedClass: 'master', olympic: true }
  const rows = { version: 5, skiers: [{ skier, checksum: skierChecksum(skier, 5) }] }
  expect(raw()).toBe(JSON.stringify(rows))
  const { text } = ok(store.exportSkier(id))
  expect(JSON.parse(text)).toEqual({ format: 'lets-ski-skiers', ...rows })
  put(before)
  ok(store.importSkiers(plan(text), true))
  expect(ok(store.get(id)).skier).toEqual(saved)
})

it('survives a money change in a five-class version 5 tab', () => {
  const winner = make('Ada', { unlockedClass: 'olympic' })
  const save = JSON.parse(raw())
  const [row] = save.skiers
  expect(save.version).toBe(5)
  expect(Object.keys(row).sort()).toEqual(['checksum', 'skier'])
  const { olympic, ...knownFields } = row.skier
  expect(damage(knownFields)).toBeUndefined()
  expect(['beginner', 'intermediate', 'advanced', 'expert', 'master']).toContain(row.skier.unlockedClass)
  expect(row.skier.unlockedClass).toBe('master')
  expect(row.checksum).toBe(skierChecksum(row.skier, 5))
  row.skier = { ...row.skier, money: 123 }
  row.checksum = skierChecksum(row.skier, 5)
  put(save)
  expect(ok(store.get(winner.id)).skier).toEqual({ ...winner, money: 123 })
})

it('rejects invalid Olympic encodings and an unsigned addition in saves and files', () => {
  const master = make('Ada', { unlockedClass: 'master' })
  for (const patch of [{ unlockedClass: 'olympic' }, { olympic: false }, { olympic: 1 },
    { olympic: true, unlockedClass: 'expert' }, { olympic: true }]) {
    const skier = { ...master, ...patch }
    const unsigned = skier.olympic === true && skier.unlockedClass === 'master'
    const save = { version: 5, skiers: [{ skier, checksum: skierChecksum(unsigned ? master : skier, 5) }] }
    put(save)
    expect(store.get(master.id)).toMatchObject({ code: 'damaged' })
    expect(store.previewImport(JSON.stringify({ format: 'lets-ski-skiers', ...save }))).toMatchObject({ code: 'damaged-file' })
  }
})

it.each([1, 2, 3, 4])('never upgrades a version %i flag or literal to Olympic', version => {
  const { skier, text } = old(Math.min(version, 3), { unlockedClass: 'master' })
  const prior = JSON.parse(text).skiers[0]
  const rows = [{ ...prior, olympic: true }, { ...prior, id: 'bad', unlockedClass: 'olympic' }]
  const skiers = version === 4 ? rows.map(skier => ({ skier, checksum: skierChecksum(skier, 4) })) : rows
  localStorage.setItem(version === 4 ? V4_KEY : LEGACY_KEY, JSON.stringify({ version, skiers }))
  ok(store.upgrade())
  expect(ok(store.get(skier.id)).skier).toEqual(skier)
  expect(store.get('bad')).toMatchObject({ code: 'damaged' })
  if (version === 4) {
    const file = (row: unknown) => JSON.stringify({ format: 'lets-ski-skiers', version, skiers: [row] })
    ok(store.importSkiers(plan(file(skiers[0])), true))
    expect(ok(store.get(skier.id)).skier).toEqual(skier)
    expect(store.previewImport(file(skiers[1]))).toMatchObject({ code: 'damaged-file' })
  }
})
