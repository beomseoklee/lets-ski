import { MAX_IMPORT_BYTES, MAX_SKIERS } from './config'
import { nonblank, record, SAVE_VERSION, seal, unseal } from './record'
import { fail } from './skier'
import type { ExportFile, Failure, Result, Skier } from './types'

const FORMAT = 'lets-ski-skiers'
export const fileTooLarge = (): Failure =>
  fail('file-too-large', `This file is too large. Skier files are at most ${MAX_IMPORT_BYTES / 1024 / 1024} MB.`)
const notOurs = () => fail('not-skier-file', "This isn't a Let's Ski skier file, or it is badly damaged.")
const edited = () => fail('damaged-file', 'This file was edited or damaged after it was exported. Nothing was imported.')

export function exportFile(skiers: Skier[], all: boolean, now = new Date()): ExportFile {
  const slug = all ? 'all-skiers'
    : skiers[0]!.name.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'skier'
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  return {
    filename: `lets-ski-${slug}-${day}.json`,
    text: JSON.stringify({ format: FORMAT, version: SAVE_VERSION, skiers: skiers.map(skier => seal(skier, SAVE_VERSION)) }, null, 2) + '\n',
    count: skiers.length,
  }
}

export function parseFile(text: string): Result<{ skiers: Skier[] }> {
  if (text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) return fileTooLarge()
  let data: unknown
  try { data = JSON.parse(text) } catch { return notOurs() }
  if (!record(data) || data.format !== FORMAT) return notOurs()
  if (typeof data.version === 'number' && data.version > SAVE_VERSION)
    return fail('newer-file', 'This file comes from a newer version of the game. Update the game, then import it again.')
  // Exports began at version 4, so nothing older can be genuine.
  if ((data.version !== 4 && data.version !== SAVE_VERSION) || Object.keys(data).length !== 3
    || !Array.isArray(data.skiers) || !data.skiers.length || data.skiers.length > MAX_SKIERS) return edited()
  const skiers: Skier[] = []
  for (const row of data.skiers as unknown[]) {
    const skier = unseal(row, data.version)
    if (!skier) {
      const name = record(row) && record(row.skier) ? row.skier.name : undefined
      return nonblank(name) && data.skiers.length > 1
        ? fail('damaged-file', `${name} was edited or damaged in this file. Nothing was imported.`) : edited()
    }
    if (skiers.some(other => other.id === skier.id)) return edited()
    skiers.push(skier)
  }
  return { ok: true, skiers }
}
