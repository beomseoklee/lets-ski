import { expect, it } from 'vitest'
import { SKIER_CLASSES } from '../skier'
import { CLASSES, TERRAIN } from './config'
import { distanceToSegment, generateCourse } from './course'

it('repeats the same layout and bends for a seed', () => {
  const { center, ...layout } = generateCourse('advanced', 0)
  const { center: again, ...repeat } = generateCourse('advanced', 0)
  expect(repeat).toEqual(layout)
  expect(again(423)).toBe(center(423))
  expect(center(0)).toBe(0)
  expect(generateCourse('advanced', 1).obstacles).not.toEqual(layout.obstacles)
})

it('alternates gates and keeps the racing line and both ends clear', () => {
  for (const level of SKIER_CLASSES) {
    const c = CLASSES[level]
    for (let seed = 0; seed < 100; seed++) {
      const { gates, obstacles, center, length, ice } = generateCourse(level, seed)
      expect([gates.length, obstacles.length, ice.length]).toEqual([c.gateCount, c.obstacleCount, c.iceCount])
      const line = [{ s: 0, x: 0 }, ...gates, { s: length, x: center(length) }]
      const side = Math.sign(gates[0]!.x - center(gates[0]!.s))
      expect(gates.every((g, i) => {
        const offset = g.x - center(g.s)
        return g.s > line[i]!.s && offset * side * (-1) ** i > 0 && Math.abs(offset) + g.width / 2 < c.halfWidth
      })).toBe(true)
      const clearEnds = (s: number, r: number) => Math.min(s, length - s) >= TERRAIN.clear + r
      expect(ice.every(p => clearEnds(p.s, p.length / 2))).toBe(true)
      expect(obstacles.every(o => clearEnds(o.s, o.radius)
        && line.slice(1).every((b, j) => distanceToSegment(o, line[j]!, b) > o.radius + TERRAIN.clearance)
        && gates.every(g => Math.abs(g.s - o.s) > o.radius || Math.abs(g.x - o.x) > o.radius + g.width / 2)
      )).toBe(true)
    }
  }
})
