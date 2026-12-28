# Skier domain

Import from `src/skier/index.ts`. All operations are synchronous and offline.
Treat inputs and catalogs as immutable. Balancing values live in `config.ts`.

## Race example

```ts
import { skierStore, getSkierControlProfile } from './skier'

function startRun(skierId: string, raceId: string) {
  const saved = skierStore.get(skierId)
  if (!saved.ok) throw new Error(saved.message)
  const controls = getSkierControlProfile(saved.skier)

  function finish(prizeMoney: number, xp: number) {
    const outcome = skierStore.recordRaceResult(skierId, {
      raceId, prizeMoney, xp, unlockClass: 'intermediate',
    })
    if (!outcome.ok) throw new Error(outcome.message)
    return outcome // applied, skier, levelsGained
  }
  return { controls, finish }
}
```

Generate a unique nonblank run ID once at the start. Reuse it for every retry,
including after a reload. Duplicate results succeed with `applied: false` and
zero levels gained. History has no eviction. Money and XP must be nonnegative
safe integers, including after addition. Optional `unlockClass` only advances
through `SKIER_CLASSES` in order of rank. Omit it for runs without an unlock.

## Rules

New skiers start with $0, three free sessions and 10 points in each ability.

- `getBaseAbilities(skier)`, `getEquipmentBonuses(skier)` and
  `getEffectiveAbilities(skier)` return full records keyed by `ABILITIES`.
  Effective values cap the sum at 100.
- `getControlProfile(effectiveAbilities)` and `getSkierControlProfile(skier)`
  use linear interpolation over 0–100. Turning sets `turnResponse` (1–4 per
  second, steering convergence rate), balance sets `stability` (0.1–0.8 fraction
  of disturbance canceled), speed sets `topSpeed` (12–35 m/s), and stamina sets
  `staminaDrain` (5–1 stamina points per second). The profile also includes `strength`
  as a fraction from 0 to 1 (effective strength divided by `MAX_ABILITY`).
- `xpForLevel(L)` is `100 * L * (L - 1) / 2` for levels 1 through
  `MAX_LEVEL` (50). `levelForXp(xp)` and `getLevel(skier)` return the highest
  threshold reached. Each level adds 0.5 to every base ability up to 100.
  `getLevelProgress(skier)` returns `{ level, currentXp, neededXp }` with XP
  earned within this level and total XP required for the next. Both are zero
  at the cap. Lifetime XP continues to accumulate.
- `train(skier, trainingId)` uses `TRAINING_OPTIONS`. Each ability has tiers
  1–3 (including `strength-1` through `strength-3`). The shared `camp-4`
  adds 6 to all five abilities before level bonuses. Free practice (e.g. `speed-1`) adds 0.2 to the
  targeted ability and awards 1 XP per session. Training fails when all targeted
  base abilities are maxed. Training and race rewards round each stored base
  ability to two decimal places after applying gains and level bonuses.
- `Skier.freeSessionsUsed` starts at zero. Each successful zero-price session
  adds one, shared across all abilities. Paid sessions and failed attempts
  leave it unchanged. `getFreeSessionsLeft(skier)` subtracts usage from
  `FREE_SESSIONS_PER_RACE` (3 in `config.ts`) and returns at least zero.
  Exhausted free practice fails with `no-free-sessions` unless the targets
  are already `maxed`, which takes priority. Each newly applied race ID
  resets usage to zero, even with no money or XP. Duplicate and rejected
  results leave usage unchanged.
- `buyEquipment(skier, itemId)` buys and equips an unowned item.
  `equip(skier, itemId)` switches to an owned item for free.
- `previewEquipment(skier, itemId)` and `previewTraining(skier, trainingId)`
  return effective `{ before, after, delta }` including level gains, ignoring
  ownership and price. Unknown IDs or impossible training show zero change.
- These actions return `{ ok: true, skier }` or `{ ok: false, code, message }`.
  `applyRaceResult(skier, result)` also returns `applied` and `levelsGained`
  on success. Pure actions leave persistence to the caller.

## Equipment

Never rename these `EQUIPMENT` IDs. Saves and art paths
`public/art/equipment/<id>.png` depend on them. Every skier owns and wears
tier 1 at creation. Poles grant equal bonuses to stamina and strength
(0, 3, 6 or 10 points each by tier).

| Slot | Starter | Sport | Pro | Elite |
| --- | --- | --- | --- | --- |
| skis | skis-1 | skis-2 | skis-3 | skis-4 |
| boots | boots-1 | boots-2 | boots-3 | boots-4 |
| poles | poles-1 | poles-2 | poles-3 | poles-4 |
| suit | suit-1 | suit-2 | suit-3 | suit-4 |
| helmet | helmet-1 | helmet-2 | helmet-3 | helmet-4 |

## Storage

`skierStore` accesses window.localStorage lazily. For another backend use
`createSkierStore(storageOrGetter)`. The key `STORAGE_KEY` contains
`{ version: 3, skiers: [...] }`. Creation timestamps are Unix milliseconds.
Every failure includes `ok: false`, a code and a user-readable message.

Versions 1 and 2 require exactly speed, turning, balance and stamina.
Version 3 also requires strength. Versions 2 and 3 require a nonnegative
safe integer `freeSessionsUsed`. Counts above the current limit remain valid.
Reads migrate valid older skiers in memory, adding `START_ABILITY` strength
and setting usage to zero for version 1. All other fields stay unchanged.

Reads never write. Before the first change to a legacy save, the store backs
up the exact original text. If backup fails, the operation returns `save-failed`
and leaves the save untouched. Ordinary version 3 edits skip this backup.
Damaged entries retain their original text. Optional `legacyDamage` indices
keep previously invalid entries that would pass version 3 validation marked
as damaged, even after other entries are removed.

- `list()` returns `{ ok: true, skiers, damaged }`. Each damaged entry reports
  its original zero-based index, optional name and reason. It occupies one of
  five slots. `create(name)` trims names to check 1–20 Unicode code points.
- `create(name)`, `get(id)` and `save(skier)` return the skier on success.
  Save replaces an existing valid skier and rejects missing race history.
  `delete(id)` removes a valid skier and returns success.
- `subscribe(listener)` returns an unsubscribe function. The listener receives
  the saved skier synchronously after `update`, `save` or `recordRaceResult`
  writes a change. Notifications are same-tab only and local to this store
  instance. Failed, refused and unchanged results produce no notification.
- Prefer `update(id, s => train(s, 'speed-1'))` for edits. Like
  `recordRaceResult(id, result)`, it reads the latest data, applies a pure
  action and commits a successful change in one storage write. Each write
  preserves unrelated entries from that read. localStorage cannot lock across
  tabs, so simultaneous read-modify-write operations can still race.
- `corrupt-save` and `newer-version` block ordinary writes. Explicit
  `resetCorruptSave()` backs up the original string before starting empty.
  For readable saves, `removeDamaged(index)` backs up just that entry before
  removing it. Both return `backupKey` on success. Refresh indices after edits.
  Storage errors return `save-failed`. If the final write fails after backup,
  the extra backup remains and the primary save is unchanged.
