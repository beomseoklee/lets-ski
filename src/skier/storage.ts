import { EQUIPMENT, MAX_ABILITY, MAX_NAME_LENGTH, MAX_SKIERS } from './config'
import { applyRaceResult, fail, newSkier, validAmount } from './skier'
import { ABILITIES, EQUIPMENT_SLOTS, SKIER_CLASSES, type DamagedEntry, type RaceOutcome, type RaceResult, type Result, type Skier, type SkierResult } from './types'

export const STORAGE_KEY = 'lets-ski.skiers'
const version = 2
const nonblank = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
const validName = (name: unknown) => nonblank(name) && name === name.trim() && [...name].length <= MAX_NAME_LENGTH
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const uniqueStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && Array.from(value).every(nonblank) && new Set(value).size === value.length

function damage(value: unknown, schema = version): string | undefined {
  if (!record(value) || !nonblank(value.id) || !validName(value.name) || !validAmount(value.createdAt))
    return 'Invalid skier identity or creation time.'
  if (!validAmount(value.money) || !validAmount(value.xp) || !SKIER_CLASSES.some(c => c === value.unlockedClass))
    return 'Invalid money, XP or class.'
  if (!uniqueStrings(value.appliedRaceIds)) return 'Invalid race history.'
  if (schema >= 2 && !validAmount(value.freeSessionsUsed)) return 'Invalid free session count.'
  const base = value.baseAbilities
  if (!record(base) || Object.keys(base).length !== ABILITIES.length || !ABILITIES.every(key => {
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

function migrateV1(skier: Omit<Skier, 'freeSessionsUsed'>): Skier {
  return { ...skier, freeSessionsUsed: 0 }
}

function generateId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// JSON.parse validates syntax. Slice the original array so even damaged numbers
// beyond JS precision and whitespace inside damaged objects survive a rewrite.
function rawEntries(raw: string) {
  const entries: string[] = []
  let depth = 0
  const offset = raw.indexOf('[') + 1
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
type Snapshot = Listing & { entries: string[], indices: Map<string, number> }
const corrupt = () => fail('corrupt-save', 'The save is unreadable. Back it up and reset to start over.')
const failed = () => fail('save-failed', 'Cannot access or write saves. Check browser permissions and free space.')
const missing = () => fail('not-found', 'The requested save entry was not found.')

function parse(raw: string | null): Result<Snapshot> {
  const state: Snapshot = { skiers: [], damaged: [], entries: [], indices: new Map() }
  if (raw === null) return { ok: true, ...state }
  let data: unknown
  try { data = JSON.parse(raw) } catch { return corrupt() }
  if (!record(data)) return corrupt()
  if (typeof data.version === 'number' && data.version > version)
    return fail('newer-version', 'This save requires a newer version of the game.')
  const schema = data.version
  if ((schema !== 1 && schema !== version) || Object.keys(data).length !== 2 || !Array.isArray(data.skiers)
    || data.skiers.length > MAX_SKIERS) return corrupt()
  state.entries = rawEntries(raw)
  if (state.entries.length !== data.skiers.length) return corrupt()
  const rows: unknown[] = data.skiers
  rows.forEach((row, index) => {
    const reason = damage(row, schema) ?? (record(row) && rows.some(other =>
      other !== row && record(other) && other.id === row.id) ? 'Duplicate skier ID.' : undefined)
    if (reason) {
      const name = record(row) && typeof row.name === 'string' ? row.name : undefined
      state.damaged.push({ index, name, reason })
    } else {
      const skier = schema === 1 ? migrateV1(row as Omit<Skier, 'freeSessionsUsed'>) : row as Skier
      if (schema !== version) state.entries[index] = JSON.stringify(skier)
      state.indices.set(skier.id, index)
      state.skiers.push(skier)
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

  function access<T>(fn: (store: Storage, raw: string | null) => Result<T>): Result<T> {
    try {
      const store = typeof storage === 'function' ? storage() : storage
      return fn(store, store.getItem(STORAGE_KEY))
    } catch { return failed() }
  }
  function read<T>(fn: (state: Snapshot, store: Storage) => Result<T>): Result<T> {
    return access<T>((store, raw) => {
      const state = parse(raw)
      return state.ok ? fn(state, store) : state
    })
  }
  function write(store: Storage, entries: string[]) {
    store.setItem(STORAGE_KEY, `{"version":${version},"skiers":[${entries.join(',')}]}`)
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
      if (!current) return missing()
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
        state.entries[state.indices.get(id)!] = serialized
        write(store, state.entries)
        notify(result.skier)
      }
      return result
    })
  }
  function remove(indexOf: (state: Snapshot) => number | undefined, damaged: boolean) {
    return read<{ backupKey?: string }>((state, store) => {
      const index = indexOf(state)
      if (index === undefined) return missing()
      const backupKey = damaged ? backup(store, state.entries[index]!) : undefined
      state.entries.splice(index, 1)
      write(store, state.entries)
      return { ok: true, backupKey }
    })
  }
  return {
    list: () => read<Listing>(({ skiers, damaged }) => ({ ok: true, skiers, damaged })),
    get: (id: string) => read<{ skier: Skier }>(({ skiers }) => {
      const skier = skiers.find(s => s.id === id)
      return skier ? { ok: true, skier } : missing()
    }),
    create: (name: string) => read<{ skier: Skier }>((state, store) => {
      if (state.entries.length >= MAX_SKIERS) return fail('slots-full', 'All skier slots are occupied.')
      if (!nonblank(name) || !validName(name.trim())) return fail('invalid-name', `Enter 1 to ${MAX_NAME_LENGTH} characters.`)
      const skier = newSkier(generateId(), name.trim(), Date.now())
      if (state.indices.has(skier.id)) return failed()
      state.entries.push(JSON.stringify(skier))
      write(store, state.entries)
      return { ok: true, skier }
    }),
    save: (skier: Skier): SkierResult => update(skier?.id, () => ({ ok: true, skier })),
    delete: (id: string) => remove(state => state.indices.get(id), false),
    removeDamaged: (index: number) => remove(state => state.damaged.find(d => d.index === index)?.index, true),
    resetCorruptSave: () => access<{ backupKey: string }>((store, raw) => {
      if (raw === null || parse(raw).ok) return fail('healthy-save', 'Use individual removal for readable saves.')
      const backupKey = backup(store, raw)
      write(store, [])
      return { ok: true, backupKey }
    }),
    subscribe,
    update,
    recordRaceResult: (id: string, result: RaceResult) => update(id, skier => applyRaceResult(skier, result)),
  }
}
export const skierStore = createSkierStore(() => window.localStorage)
