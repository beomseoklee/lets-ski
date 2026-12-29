import { expect, it } from 'vitest'
import { EQUIPMENT, EQUIPMENT_SLOTS } from '../skier'
import { gearLook } from './gear-look'

it.each(EQUIPMENT_SLOTS)('covers every %s with a distinct palette and falls back by slot', slot => {
  const items = EQUIPMENT.filter(item => item.slot === slot)
  const looks = items.map(({ id }) => {
    const look = gearLook({ [slot]: id })[slot]
    expect(look.id).toBe(id)
    return look
  })
  for (const [i, look] of looks.entries()) {
    for (const other of looks.slice(i + 1)) {
      if ('yoke' in look && 'yoke' in other && look.body === other.body) {
        expect(look.yoke).toBe('stripe')
        expect(other.yoke).toBe('panels')
        expect(other.pads).toBe(true)
        continue
      }
      const colors = Object.entries(look).filter(([, value]) => typeof value === 'number' && value > 0xff)
      const distances = colors.map(([key, color]) => {
        const b = Number(Reflect.get(other, key))
        return Math.hypot(...[0, 8, 16].map(shift => ((Number(color) >> shift) & 255) - ((b >> shift) & 255)))
      })
      expect(Math.max(...distances)).toBeGreaterThan(100)
    }
  }
  for (const id of ['unknown', 'toString', slot === 'helmet' ? 'suit-4' : 'helmet-4']) {
    expect(gearLook({ [slot]: id })[slot]).toBe(looks[0])
  }
})

it('mixes the five slots independently including the original starter colours', () => {
  const starter = gearLook()
  expect(starter).toMatchObject({
    suit: { body: 0xf0201a, legs: 0x1f2f5e }, boots: { shell: 0xf5fcff },
    helmet: { shell: 0x1f2f5e }, skis: { deck: 0xf0201a }, poles: { shaft: 0xa3b5ce },
  })
  expect(gearLook({ poles: 'poles-2', helmet: 'helmet-4', skis: 'bad' })).toEqual({
    ...starter, poles: gearLook({ poles: 'poles-2' }).poles, helmet: gearLook({ helmet: 'helmet-4' }).helmet,
  })
})
