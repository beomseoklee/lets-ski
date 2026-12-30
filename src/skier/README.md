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

- `newSkier(id, name, now, look = DEFAULT_LOOK)` and `store.create(name, look?)`
  use the seven parts in `LOOK_PARTS`. Each part takes one of its own IDs from
  `LOOK_OPTIONS`. Keep these IDs stable across releases. Missing or extra parts
  and unknown options invalidate a version 5 row even with a matching checksum.
  `store.update(id, s => changeLook(s, look))` changes only appearance for free.
  The pure action returns `invalid-look` for invalid choices.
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
`createSkierStore(storageOrGetter)`. `STORAGE_KEY` contains
`{ version: 5, skiers: [{ skier, checksum }, ...] }`. Creation timestamps are Unix milliseconds.
Every failure includes `ok: false`, a code and a user-readable message.

Version 5 saves and exports represent Olympic as `"unlockedClass":"master","olympic":true`.
Older version 5 tabs reject unknown classes but preserve extra fields and include
them in the checksum. In memory the class is `olympic` and the flag is absent.
Existing Master skiers stay at Master because the history contains only random
race IDs. Without class or place, it cannot prove a previous Master podium.

Versions 1 and 2 require exactly speed, turning, balance and stamina.
Later versions also require strength. Version 2 and later require a nonnegative
safe integer `freeSessionsUsed`. Counts above the current limit remain valid.

The first existing key wins, even for an empty string or unreadable data.

1. `STORAGE_KEY` (`lets-ski.save-5`) holds version 5.
2. `V4_KEY` (`lets-ski.save`) holds version 4. Verify each row against the
   version 4 fields and checksum before adding `DEFAULT_LOOK`.
3. `LEGACY_KEY` (`lets-ski.skiers`) holds versions 1–3. Add strength at
   `START_ABILITY` for versions 1–2 and zero sessions used for version 1.
   Add `DEFAULT_LOOK` to all three. Versions 1–4 discard any stray `olympic` flag.

Ordinary reads migrate in memory. At startup `mountApp` calls `upgrade()` to
write intact rows with version 5 checksums. If writing fails, the next change
tries again. Failed rows keep their original text and receive no new checksum.
If a misplaced row already has a valid version 5 checksum, the optional
`legacyDamage` index list keeps it flagged after copying.

The game never writes or removes either older key. An old tab keeps using its
own save. Later writes there cannot change or lock version 5, and progress in
that tab stays separate. Deleting every skier or starting over leaves an empty
version 5 save. To migrate again, export progress worth keeping, remove
`lets-ski.save-5` in browser storage and reload. Version 4 still takes precedence
over versions 1–3.

### Checksums

Each skier has an HMAC-SHA256 checksum over the save version and its canonical
JSON (sorted keys, every field included), so formatting never matters. A row
with a missing or wrong checksum is listed as damaged. It can't be played,
changed or exported, and other skiers still work. Its text is kept until the
player confirms removal, which makes a backup.

Under either checksummed key, an older envelope version marks its rows as
changed. A higher version returns `newer-version`.

**This stops casual editing and catches accidental damage. It is not security.**
The key ships in the page's code, so anyone who reads the code can compute valid
checksums. These also still work:

- removing both checksummed keys and editing the unsigned version 1–3 save,
  because that looks like a first upgrade
- restoring an older genuine save or export to undo a purchase or a bad spell
- running the game's own code from the browser console

Changing the key or the canonical form invalidates every existing save and export.

### Export and import

A file is readable JSON: `{ format: 'lets-ski-skiers', version: 5, skiers: [{ skier, checksum }] }`,
with the same rows as the save. Import verifies version 4 files before adding
the default look. Relabeling a file invalidates its checksums. Import refuses
versions below 4 and reports `newer-file` above 5.

- `exportSkier(id)` and `exportAll()` return `{ filename, text, count, skipped }`.
  Damaged skiers are left out and counted in `skipped`.
- `previewImport(text)` checks size (`MAX_IMPORT_BYTES`), format, version, fields
  and checksums. It returns a `plan` listing each skier, any skier it would replace,
  and the slots needed and free. It changes nothing.
- `importSkiers(plan, replace)` checks everything again, then adds all skiers in one
  write or changes nothing. It refuses with `save-changed` if the save changed since
  the preview, with `replace-needed` if a skier exists and `replace` is false, and
  with `slots-full` if they don't fit. A replaced skier also keeps the race IDs
  recorded in this browser, so no race pays twice.
- A damaged entry with the same ID is never replaced. The import takes a free slot.

- `list()` returns `{ ok: true, skiers, damaged }`. Each damaged entry reports
  its original zero-based index, optional ID and name, and reason. Using its ID
  returns `damaged`. It occupies one of
  five slots. `create(name)` trims names to check 1–20 Unicode code points.
- `create(name)`, `get(id)` and `save(skier)` return the skier on success.
  Save replaces an existing valid skier and rejects missing race history.
  `delete(id)` removes a valid skier and returns success.
- `subscribe(listener)` returns an unsubscribe function. The listener receives
  the saved skier synchronously after `update`, `save` or `recordRaceResult`
  writes a change, and after an import replaces that skier. Notifications are same-tab only and local to this store
  instance. Failed, refused and unchanged results produce no notification.
- Prefer `update(id, s => train(s, 'speed-1'))` for edits. Like
  `recordRaceResult(id, result)`, it reads the latest data, applies a pure
  action and commits a successful change in one storage write. Each write
  preserves unrelated entries from that read. localStorage cannot lock across
  tabs, so simultaneous read-modify-write operations can still race.
- `corrupt-save` and `newer-version` block ordinary writes. Explicit
  `resetCorruptSave()` backs up the original string before starting empty (an older key serves as its own backup).
  For readable saves, `removeDamaged(index)` backs up just that entry before
  removing it. Both return `backupKey` on success. Refresh indices after edits.
  Storage errors return `save-failed`. If the final write fails after backup,
  the extra backup remains and the primary save is unchanged.
