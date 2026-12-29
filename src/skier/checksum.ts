import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

// Ships with the page, so this deters casual edits only. Changing it invalidates every save and export.
const KEY = utf8ToBytes('09784e669d23586b69ec2d006c4c3e335bbbd1d0764cbf19a9b1c53440ff9a84')

export function hmacSha256Hex(key: Uint8Array, message: Uint8Array): string {
  return bytesToHex(hmac(sha256, key, message))
}

/** JSON with sorted keys, so formatting and key order never affect the checksum. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (typeof value !== 'object' || value === null) return JSON.stringify(value)
  const fields = value as Record<string, unknown>
  return `{${Object.keys(fields).sort().map(key => `${JSON.stringify(key)}:${canonical(fields[key])}`).join(',')}}`
}

export function skierChecksum(skier: unknown, version: number): string {
  return hmacSha256Hex(KEY, utf8ToBytes(`lets-ski/skier/v${version}\n${canonical(skier)}`))
}

export function checksumMatches(skier: unknown, version: number, checksum: unknown): boolean {
  return typeof checksum === 'string' && /^[0-9a-f]{64}$/.test(checksum) && skierChecksum(skier, version) === checksum
}
