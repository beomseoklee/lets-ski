import { expect, it } from 'vitest'
import { canonical, checksumMatches, hmacSha256Hex, skierChecksum } from './checksum'

const text = (value: string) => new TextEncoder().encode(value)
// Published vectors: RFC 4231 cases 1, 2, 3 and 6.
it.each([
  [new Uint8Array(20).fill(0x0b), text('Hi There'), 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7'],
  [text('Jefe'), text('what do ya want for nothing?'), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'],
  [new Uint8Array(20).fill(0xaa), new Uint8Array(50).fill(0xdd), '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe'],
  [new Uint8Array(131).fill(0xaa), text('Test Using Larger Than Block-Size Key - Hash Key First'),
    '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54'],
])('matches RFC 4231 vector %#', (key, message, expected) => {
  expect(hmacSha256Hex(key, message)).toBe(expected)
})

it('ignores key order but covers every field, array order and the version', () => {
  const a = { b: [1, { d: '"', c: null }], a: 0.2 }
  expect(canonical(a)).toBe('{"a":0.2,"b":[1,{"c":null,"d":"\\""}]}')
  const sum = skierChecksum(a, 4)
  expect(checksumMatches({ a: 0.2, b: [1, { c: null, d: '"' }] }, 4, sum)).toBe(true)
  for (const other of [{ ...a, extra: 1 }, { ...a, b: [...a.b].reverse() }, { ...a, a: '0.2' }])
    expect(checksumMatches(other, 4, sum)).toBe(false)
  expect(checksumMatches(a, 5, sum)).toBe(false)
  for (const bad of [undefined, null, '', sum.toUpperCase(), [sum]]) expect(checksumMatches(a, 4, bad)).toBe(false)
})
