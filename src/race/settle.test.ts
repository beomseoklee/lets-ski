import { expect, it, vi } from 'vitest'
import { createSkierStore } from '../skier'
import { createRaceId, prizeFor, settleRace, xpFor } from './index'

function setup() {
  const data = new Map<string, string>()
  const storage = {
    get length() { return data.size },
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
  }
  const store = createSkierStore(storage)
  const saved = store.create('Ada')
  if (!saved.ok) throw Error(saved.message)
  return { storage, store, skier: saved.skier }
}
const winner = { id: 0, name: 'Ada', place: 1, finishTime: 55, missed: 0, penalty: 0, total: 55, dnf: false }

it('retries a failed save and pays once even across a reload', () => {
  const { storage, store, skier } = setup()
  const id = createRaceId()
  const settle = (target = store) => settleRace(target, skier.id, id, [winner], 'beginner')
  vi.spyOn(storage, 'setItem').mockImplementationOnce(() => { throw Error('quota') })
  expect(settle()).toMatchObject({ ok: false, code: 'save-failed' })
  const expected = {
    money: skier.money + prizeFor('beginner', 1), xp: xpFor('beginner', 1),
    appliedRaceIds: [id], unlockedClass: 'intermediate',
  }
  expect(settle()).toMatchObject({ applied: true, skier: expected })
  expect(settle()).toMatchObject({ applied: false, skier: expected })
  expect(settle(createSkierStore(storage))).toMatchObject({ applied: false, skier: expected })
})

it('rejects live standings and gives no reward or promotion for DNF', () => {
  const { store, skier } = setup()
  const row = { ...winner, finishTime: null, total: null }
  expect(settleRace(store, skier.id, 'run', [row], 'beginner').ok).toBe(false)
  expect(settleRace(store, skier.id, 'run', [{ ...row, dnf: true }], 'beginner')).toMatchObject({
    applied: true, skier: { xp: 0, money: skier.money, unlockedClass: 'beginner' },
  })
})

it('allocates distinct IDs even without randomUUID', () => {
  vi.stubGlobal('crypto', {})
  try {
    expect(createRaceId()).not.toBe(createRaceId())
  } finally {
    vi.unstubAllGlobals()
  }
})
