import * as T from 'three'
import { expect, it } from 'vitest'
import { DEFAULT_LOOK, LOOK_OPTIONS, LOOK_PARTS } from '../skier/look'
import { gearLook } from './gear-look'
import { geometry } from './skier-geometry'

it('keys each bare option by shape and colour and keeps head normals finite', () => {
  const cache = new Map<string, T.BufferGeometry>()
  for (const part of LOOK_PARTS) {
    const variants = LOOK_OPTIONS[part].map(({ id }) => {
      const look = { ...DEFAULT_LOOK, [part]: id }
      const { head, helmet } = geometry(gearLook(), cache, look, true)
      expect(helmet).toBeUndefined()
      expect(head).not.toBe(geometry(gearLook(), cache, look).head)
      expect(head.getAttribute('normal').array.every(Number.isFinite)).toBe(true)
      expect(head.index!.count / 3).toBeLessThanOrEqual(1200)
      return ['position', 'color'].map(key => head.getAttribute(key).array.join(',')).join('/')
    })
    expect(new Set(variants).size).toBe(variants.length)
  }
  for (const part of cache.values()) part.dispose()
  expect(cache.size).toBe(0)
})

it.each([1, 2, 3, 4])('covers eyes, ears and hair roots but leaves the lower face visible in helmet %i', tier => {
  const cache = new Map<string, T.BufferGeometry>()
  const gear = gearLook({ helmet: 'helmet-' + tier })
  const ray = new T.Raycaster()
  for (const hair of LOOK_OPTIONS.hair) for (const nose of LOOK_OPTIONS.nose) {
    const look = { ...DEFAULT_LOOK, hair: hair.id, nose: nose.id, eyes: 'eyes-lashes' as const }
    const parts = geometry(gear, cache, look)
    const head = new T.Mesh(parts.head), cap = new T.Mesh(parts.helmet)
    function sample(x: number, y: number, z: number, angle: number) {
      const direction = new T.Vector3(-Math.sin(angle), 0, Math.cos(angle))
      ray.set(new T.Vector3(x, y, z).addScaledVector(direction, -.4), direction)
      const skin = ray.intersectObject(head)[0]
      const gear = ray.intersectObject(cap)[0]
      return (skin?.distance ?? Infinity) - (gear?.distance ?? Infinity)
    }
    for (const s of [-1, 1]) {
      for (const x of [.02, .036, .052]) for (const y of [.104, .115, .13])
        expect(sample(s * x, y, -.1, 0)).toBeGreaterThan(.01)
      expect(sample(s * .09, .085, -.009, s * Math.PI / 2)).toBeGreaterThan(.008)
      expect(sample(0, .16, .08, s * 2.6)).toBeGreaterThan(.01)
      for (const y of [.048, .078]) expect(sample(0, y, -.11, s * .37)).toBeLessThan(0)
    }
    const p = parts.head.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      if (y > .08 && z > 0) expect(Math.hypot(x / .109, z / .12)).toBeLessThan(1)
      if (y > .09 && z < -.1) expect(z).toBeGreaterThan(-.132 + 4 * x * x)
    }
  }
  for (const part of cache.values()) part.dispose()
})

it.each([1, 2, 3, 4])('keeps every hair vertex outside helmet %i and between the ear pads', tier => {
  const gear = gearLook({ helmet: 'helmet-' + tier })
  const cache = new Map<string, T.BufferGeometry>()
  const look = { ...DEFAULT_LOOK, eyes: 'eyes-lashes' as const }
  const bald = geometry(gear, cache, { ...look, hair: 'hair-none' })
  const first = bald.head.getAttribute('position').count
  const cap = new T.Mesh(bald.helmet, new T.MeshBasicMaterial({ side: T.DoubleSide }))
  const ray = new T.Raycaster()
  ray.ray.direction.set(.013, -1, .019).normalize()
  for (const { id } of LOOK_OPTIONS.hair) {
    const face = { ...look, hair: id }
    for (const bare of [true, false]) {
      const { head } = geometry(gear, cache, face, bare)
      expect(head.index!.count / 3).toBeLessThanOrEqual(1200)
      const p = head.getAttribute('position')
      for (let i = first; i < p.count; i++) {
        ray.ray.origin.fromBufferAttribute(p, i)
        expect(Math.abs(p.getX(i))).toBeLessThanOrEqual(.125)
        if (!bare) expect(ray.intersectObject(cap)).toHaveLength(0)
      }
    }
  }
  cap.material.dispose()
  for (const part of cache.values()) part.dispose()
})

it('covers the bare Curly scalp under the curls at the crown, sides and nape', () => {
  const cache = new Map<string, T.BufferGeometry>()
  const gear = gearLook()
  const bald = geometry(gear, cache, { ...DEFAULT_LOOK, hair: 'hair-none' }, true).head
  const { head } = geometry(gear, cache, { ...DEFAULT_LOOK, hair: 'hair-curly' }, true)
  // Exclude the twelve eight-sided curls so they cannot mask holes in the cap.
  head.setDrawRange(0, head.index!.count - 12 * 32 * 3)
  const mesh = new T.Mesh(head, new T.MeshBasicMaterial())
  const ray = new T.Raycaster()
  const center = new T.Vector3(0, .111, -.01)
  const hair = LOOK_OPTIONS.hairColor.find(v => v.id === DEFAULT_LOOK.hairColor)!
  for (const elevation of [1.56, .9, .45, .24, -.18]) {
    for (let j = -8; j <= 8; j++) {
      if (elevation < 0 && Math.abs(j) > 3) continue
      const a = j * Math.PI / 16
      const out = new T.Vector3(Math.sin(a), Math.tan(elevation), Math.cos(a)).normalize()
      ray.set(center.clone().addScaledVector(out, .3), out.negate())
      const hit = ray.intersectObject(mesh)[0]!
      expect(hit.face!.a).toBeGreaterThanOrEqual(bald.getAttribute('position').count)
      expect(new T.Color().fromBufferAttribute(head.getAttribute('color'), hit.face!.a).getHex()).toBe(hair.color)
    }
  }
  mesh.material.dispose()
  for (const part of cache.values()) part.dispose()
})
