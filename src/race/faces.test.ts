import { expect, it } from 'vitest'
import { LOOK_OPTIONS, LOOK_PARTS } from '../skier/look'
import { OPPONENTS } from './config'
import { rivalFaces } from './faces'

it('replays a distinct lineup with every face part varied', () => {
  for (const seed of [0, 1, 42, 8732, 0xffffffff]) {
    const faces = rivalFaces(seed)
    expect(faces).toEqual(rivalFaces(seed))
    expect(faces).not.toEqual(rivalFaces(seed + 1))
    expect(new Set(faces.map(face => JSON.stringify(face))).size).toBe(OPPONENTS)
    for (const part of LOOK_PARTS) {
      const ids = new Set(faces.map(face => face[part]))
      expect(ids.size).toBeGreaterThan(1)
      for (const id of ids) expect(LOOK_OPTIONS[part].some(v => v.id === id)).toBe(true)
    }
  }
})
