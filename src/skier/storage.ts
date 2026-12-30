import { DEFAULT_LOOK } from './look'
import { MAX_NAME_LENGTH, MAX_SKIERS, START_ABILITY } from './config'
import { CHANGED_MESSAGE, damage, nonblank, record, SAVE_VERSION as version, seal, unseal, validName } from './record'
import { applyRaceResult, fail, newSkier, validAmount, validLook } from './skier'
import { exportFile, parseFile } from './transfer'
import type { DamagedEntry, ExportFile, ImportItem, ImportPlan, RaceOutcome, RaceResult, Result, Skier, SkierResult } from './types'

export const STORAGE_KEY = 'lets-ski.save-5'
export const V4_KEY = 'lets-ski.save'
/** Versions 1 to 3. Read until STORAGE_KEY exists, never written, so older games keep working on their own save. */
export const LEGACY_KEY = 'lets-ski.skiers'

function migrate({ olympic, ...skier }: Skier & { olympic?: unknown }, schema: number): Skier {
  return {
    ...skier, look: { ...DEFAULT_LOOK }, freeSessionsUsed: schema === 1 ? 0 : skier.freeSessionsUsed,
    baseAbilities: schema < 3 ? { ...skier.baseAbilities, strength: START_ABILITY } : skier.baseAbilities,
  }
}
const pack = (skier: Skier) => JSON.stringify(seal(skier, version))

function generateId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// JSON.parse validates syntax. Slice the original array so even damaged numbers
// beyond JS precision and whitespace inside damaged objects survive a rewrite.
function rawEntries(raw: string) {
  const entries: string[] = []
  let depth = 0
  const offset = raw.indexOf('[', raw.indexOf('"skiers"')) + 1
  let start = offset
  for (const token of raw.slice(offset).matchAll(/"(?:[^"\\]|\\.)*"|[\]\[{},]/g)) {
    const char = token[0]
    if (char.startsWith('"')) continue
    const end = offset + token.index!
    if (!depth && (char === ',' || char === ']')) {
      const entry = raw.slice(start, end).trim()
      if (entry) entries.push(entry)
      if (char === ']') break
      start = end + 1
    } else if (char === '[' || char === '{') depth++
    else if (char !== ',') depth--
  }
  return entries
}

type Listing = { skiers: Skier[], damaged: DamagedEntry[] }
type Snapshot = Listing & {
  entries: string[], legacyDamage: number[], indices: Map<string, number>
}
const corrupt = () => fail('corrupt-save', 'The save is unreadable. Back it up and reset to start over.')
const failed = () => fail('save-failed', 'Cannot access or write saves. Check browser permissions and free space.')
const missing = ({ damaged }: Listing, id?: string) => id !== undefined && damaged.some(entry => entry.id === id)
  ? fail('damaged', CHANGED_MESSAGE) : fail('not-found', 'The requested save entry was not found.')

function parse(raw: string | null, key: string): Result<Snapshot> {
  const legacy = key === LEGACY_KEY
  const expected = legacy ? 3 : key === V4_KEY ? 4 : version
  const state: Snapshot = { skiers: [], damaged: [], entries: [], legacyDamage: [], indices: new Map() }
  if (raw === null) return { ok: true, ...state }
  let data: unknown
  try { data = JSON.parse(raw) } catch { return corrupt() }
  if (!record(data)) return corrupt()
  if (typeof data.version === 'number' && data.version > expected)
    return fail('newer-version', 'This save requires a newer version of the game.')
  const schema = data.version
  if ((schema !== 1 && schema !== 2 && schema !== 3 && schema !== 4 && schema !== version) || !Array.isArray(data.skiers)
    || data.skiers.length > MAX_SKIERS) return corrupt()
  const rows: unknown[] = data.skiers
  let legacyDamage: number[] = []
  if (((legacy && schema === 3) || (key === STORAGE_KEY && schema === version)) && 'legacyDamage' in data) {
    const indices = data.legacyDamage
    if (Object.keys(data).length !== 3 || !Array.isArray(indices)
      || !indices.every(i => validAmount(i) && i < rows.length)) return corrupt()
    legacyDamage = indices
  } else if (Object.keys(data).length !== 2) return corrupt()
  state.entries = rawEntries(raw)
  if (state.entries.length !== rows.length) return corrupt()
  const checked = rows.map((row, index): Skier | string => {
    if (!legacy) {
      if (legacyDamage.includes(index)) return CHANGED_MESSAGE
      const skier = schema === expected && unseal(row, schema)
      if (!skier) return CHANGED_MESSAGE
      if (expected === 4) state.entries[index] = pack(skier)
      return skier
    }
    if (legacyDamage.includes(index)) return 'Damaged in an earlier save.'
    const reason = damage(row, schema)
    if (reason) return reason
    const skier = migrate(row as Skier, schema)
    state.entries[index] = pack(skier)
    return skier
  })
  checked.forEach((result, index) => {
    const duplicate = typeof result !== 'string'
      && checked.some((other, i) => i !== index && typeof other !== 'string' && other.id === result.id)
    if (typeof result === 'string' || duplicate) {
      const row = rows[index]
      // A misplaced v5 row would otherwise become playable when copied verbatim.
      if (typeof result === 'string' && (schema !== version || legacyDamage.includes(index))
        && unseal(row, version)) state.legacyDamage.push(index)
      const fields = record(row) && record(row.skier) ? row.skier : row
      const text = (key: string) => record(fields) && typeof fields[key] === 'string' ? fields[key] : undefined
      state.damaged.push({ index, id: text('id'), name: text('name'),
        reason: typeof result === 'string' ? result : 'Duplicate skier ID.' })
    } else {
      state.indices.set(result.id, index)
      state.skiers.push(result)
    }
  })
  return { ok: true, ...state }
}

export function createSkierStore(storage: Storage | (() => Storage)) {
  const listeners = new Set<(skier: Skier) => void>()

  function subscribe(listener: (skier: Skier) => void): () => void {
    const callback = (skier: Skier) => listener(skier)
    listeners.add(callback)
    return () => { listeners.delete(callback) }
  }

  function notify(skier: Skier) {
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue
      try { listener(skier) }
      catch (error) { console.error('Skier listener failed', error) }
    }
  }

  function access<T>(fn: (store: Storage, raw: string | null, key: string) => Result<T>): Result<T> {
    try {
      const store = typeof storage === 'function' ? storage() : storage
      for (const key of [STORAGE_KEY, V4_KEY]) {
        const raw = store.getItem(key)
        if (raw !== null) return fn(store, raw, key)
      }
      return fn(store, store.getItem(LEGACY_KEY), LEGACY_KEY)
    } catch { return failed() }
  }
  function read<T>(fn: (state: Snapshot, store: Storage) => Result<T>): Result<T> {
    return access<T>((store, raw, key) => {
      const state = parse(raw, key)
      return state.ok ? fn(state, store) : state
    })
  }
  function write(store: Storage, { entries, legacyDamage }: Snapshot, removed?: string) {
    const backupKey = removed === undefined ? undefined : backup(store, removed)
    const flags = legacyDamage.length ? `,"legacyDamage":[${legacyDamage.join(',')}]` : ''
    store.setItem(STORAGE_KEY, `{"version":${version},"skiers":[${entries.join(',')}]${flags}}`)
    return backupKey
  }
  function backup(store: Storage, raw: string) {
    const prefix = `${STORAGE_KEY}.backup.${Date.now()}`
    let key = prefix
    for (let i = 1; store.getItem(key) !== null; i++) key = `${prefix}.${i}`
    store.setItem(key, raw)
    return key
  }
  function update(id: string, fn: (skier: Skier) => RaceOutcome): RaceOutcome
  function update(id: string, fn: (skier: Skier) => SkierResult): SkierResult
  function update(id: string, fn: (skier: Skier) => SkierResult): SkierResult {
    return read<{ skier: Skier }>((state, store) => {
      const current = state.skiers.find(s => s.id === id)
      if (!current) return missing(state, id)
      const result = fn(current)
      if (!result.ok) return result
      const reason = damage(result.skier)
      if (reason || result.skier.id !== id) return fail('invalid-skier', reason ?? 'Cannot change skier ID.')
      if (result.skier !== current) {
        const retained = new Set(result.skier.appliedRaceIds)
        if (current.appliedRaceIds.some(id => !retained.has(id)))
          return fail('invalid-skier', 'Race history is missing. Reload the latest skier before saving.')
        const serialized = JSON.stringify(result.skier)
        if (serialized === JSON.stringify(current)) return result
        state.entries[state.indices.get(id)!] = pack(result.skier)
        write(store, state)
        notify(result.skier)
      }
      return result
    })
  }
  function remove(indexOf: (state: Snapshot) => number | undefined, damaged: boolean) {
    return read<{ backupKey?: string }>((state, store) => {
      const index = indexOf(state)
      if (index === undefined) return missing(state)
      state.legacyDamage = state.legacyDamage.filter(i => i !== index).map(i => i > index ? i - 1 : i)
      const [removed] = state.entries.splice(index, 1)
      const backupKey = write(store, state, damaged ? removed : undefined)
      return { ok: true, backupKey }
    })
  }
  function exported(skiers: Skier[], all: boolean, skipped: number): Result<ExportFile & { skipped: number }> {
    return skiers.length ? { ok: true, ...exportFile(skiers, all), skipped }
      : fail('nothing-to-export', 'There are no undamaged skiers to export.')
  }
  function planImport(state: Snapshot, saved: string | null, text: string): Result<{ plan: ImportPlan }> {
    const file = parseFile(text)
    if (!file.ok) return file
    const items: ImportItem[] = file.skiers.map(incoming =>
      ({ incoming, existing: state.skiers.find(skier => skier.id === incoming.id) }))
    const needed = items.filter(item => !item.existing).length
    const free = MAX_SKIERS - state.entries.length
    return { ok: true, plan: { text, saved, items, needed, free, fits: needed <= free } }
  }
  return {
    /** Copies a save from before version 5 to the new key, with checksums. Call once at startup. */
    upgrade: () => access<{ upgraded: boolean }>((store, raw, key) => {
      if (raw === null || key === STORAGE_KEY) return { ok: true, upgraded: false }
      const state = parse(raw, key)
      if (!state.ok) return state
      write(store, state)
      return { ok: true, upgraded: true }
    }),
    exportSkier: (id: string) => read<ExportFile & { skipped: number }>(state => {
      const skier = state.skiers.find(s => s.id === id)
      return skier ? exported([skier], false, 0) : missing(state, id)
    }),
    exportAll: () => read<ExportFile & { skipped: number }>(({ skiers, damaged }) =>
      exported(skiers, true, damaged.length)),
    /** Checks a file and describes the import without changing anything. */
    previewImport: (text: string) => access<{ plan: ImportPlan }>((_, raw, key) => {
      const state = parse(raw, key)
      return state.ok ? planImport(state, raw, text) : state
    }),
    /** Adds every skier in the file with one write, or changes nothing. */
    importSkiers(plan: ImportPlan, replace: boolean): Result<{ skiers: Skier[] }> {
      const replaced: Skier[] = []
      const result = access<{ skiers: Skier[] }>((store, raw, key) => {
        if (raw !== plan.saved)
          return fail('save-changed', 'Your skiers changed since this preview. Choose the file again.')
        const state = parse(raw, key)
        if (!state.ok) return state
        const checked = planImport(state, raw, plan.text)
        if (!checked.ok) return checked
        const { items, fits } = checked.plan
        if (!replace && items.some(item => item.existing))
          return fail('replace-needed', 'A skier in this file is already in this browser. Confirm to replace it.')
        if (!fits) return fail('slots-full', 'There are not enough free skier slots for this file.')
        const skiers = items.map(({ incoming, existing }) => {
          if (!existing) {
            state.entries.push(pack(incoming))
            return incoming
          }
          // Races already paid here stay paid, even when an older file replaces the skier.
          const skier = { ...incoming, appliedRaceIds: [...new Set([...incoming.appliedRaceIds, ...existing.appliedRaceIds])] }
          state.entries[state.indices.get(skier.id)!] = pack(skier)
          replaced.push(skier)
          return skier
        })
        write(store, state)
        return { ok: true, skiers }
      })
      if (result.ok) replaced.forEach(notify)
      return result
    },
    list: () => read<Listing>(({ skiers, damaged }) => ({ ok: true, skiers, damaged })),
    get: (id: string) => read<{ skier: Skier }>(state => {
      const skier = state.skiers.find(s => s.id === id)
      return skier ? { ok: true, skier } : missing(state, id)
    }),
    create: (name: string, look = DEFAULT_LOOK) => read<{ skier: Skier }>((state, store) => {
      if (state.entries.length >= MAX_SKIERS) return fail('slots-full', 'All skier slots are occupied.')
      if (!nonblank(name) || !validName(name.trim())) return fail('invalid-name', `Enter 1 to ${MAX_NAME_LENGTH} characters.`)
      if (!validLook(look)) return fail('invalid-look', 'Choose a valid option for each part.')
      const skier = newSkier(generateId(), name.trim(), Date.now(), look)
      if (state.indices.has(skier.id)) return failed()
      state.entries.push(pack(skier))
      write(store, state)
      return { ok: true, skier }
    }),
    save: (skier: Skier): SkierResult => update(skier?.id, () => ({ ok: true, skier })),
    delete: (id: string) => remove(state => state.indices.get(id), false),
    removeDamaged: (index: number) => remove(state => state.damaged.find(d => d.index === index)?.index, true),
    resetCorruptSave: () => access<{ backupKey: string }>((store, raw, key) => {
      if (raw === null || parse(raw, key).ok) return fail('healthy-save', 'Use individual removal for readable saves.')
      // The old key is never written, so it is already the backup.
      const backupKey = key === STORAGE_KEY ? backup(store, raw) : key
      store.setItem(STORAGE_KEY, JSON.stringify({ version, skiers: [] }))
      return { ok: true, backupKey }
    }),
    subscribe,
    update,
    recordRaceResult: (id: string, result: RaceResult) => update(id, skier => applyRaceResult(skier, result)),
  }
}
export const skierStore = createSkierStore(() => window.localStorage)
