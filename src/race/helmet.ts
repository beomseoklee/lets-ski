import { black, gold, ice, navy, snow, steel, type GearLook } from './gear-look'
import { shape, type Point } from './figure-shape'

const { sin, cos, PI, abs } = Math
const mm = (x: number, y: number, z: number): Point => [x / 1000, y / 1000, z / 1000]

export function helmet({ id, rim, vents, ridge, rear }: GearLook['helmet']) {
  const sport = id === 'helmet-2', pro = id === 'helmet-3', starter = id === 'helmet-1'
  const shell = -5, strap = -6, trim = ridge ? gold : sport ? snow : strap
  return shape(({ face, grid, ball, lathe, shade }) => {
    // The shell's lower rim follows the brow up from the nape.
    const profile = [[0, 0, 38], [102, 120, 40], [116, 133, 80], [119, 137, 141],
      [120, 139, 149], [114, 132, 173], [99, 119, 199], [74, 91, 223], [0, 0, 246]] as const
    function dome(i: number, j: number, lift = 0): Point {
      const [r, d, y] = profile[i]!
      const shift = [0, 0, 0, 0, 0, .09, -.055, .16, 0][i]!
      const base = [0, .61, 1.23, ridge && i >= 4 ? 2 : 1.82, 2.32, 2.76, PI][abs(j)]!
      const a = Math.sign(j) * (base + shift * sin(base)), front = Math.max(0, -cos(a))
      const rise = i === 0 ? 0 : i === 1 ? 108 * front : i === 2 ? 70 * front :
        i === 3 ? 15 * front : i === 4 ? 16 * front : 0
      const peak = i === 3 || i === 4 ? 21 : i === 2 ? 11 : 0
      const slope = i >= 3 && i <= 7 ? 21 * cos(a) * sin(a) ** 2 : 0
      return mm((r + lift) * sin(a), y + rise + slope, (d + lift) * cos(a) - peak * front ** 2)
    }
    for (let i = 0; i < profile.length - 1; i++) for (let j = -6; j < 6; j++) {
      const side = abs(j + .5)
      const a = dome(i, j), b = dome(i, j + 1), c = dome(i + 1, j + 1), d = dome(i + 1, j)
      const color = i === 0 ? navy : ridge && i === 3 ? gold : pro && i === 2 ? navy :
        sport && side < (i < 5 ? 4 : 3) && i < 7 ? rear : shell
      const start = 2
      if (i < 4 || i >= 4 + vents || side < start || side > start + 1) {
        const light = i >= 4 ? .04 + (j >= 3 ? .13 : 0) : 0
        shade(1 + light + .2 * sin(i * 17 + j * 31))
        face(color, a, b, c)
        shade(1 + light + .2 * cos(i * 13 - j * 5))
        face(color, a, c, d)
        shade(1)
        continue
      }
      // Fold the upper edge out into a fin, and recess the opening behind it.
      const mix = (u: Point, v: Point, t: number): Point =>
        [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t]
      function edge(k: number, t: number, lift: number) {
        const tip = abs(k) === 3 && !sport
        const f = tip && t > 0 && t < 1 ? .24 : t
        const offset = tip || ridge ? 0 : lift
        return mix(dome(i, k, offset), dome(i + 1, k, offset), f)
      }
      const rows = [[0, 0], [.06, 0], [.09, -2], [.67, -2], [.69, sport ? 0 : 5],
        [ridge ? .96 : .89, sport ? 0 : 5], [1, 0]] as const
      const colors = [color, black, ridge ? ice : 0x070e22, navy, ridge ? gold : color, color]
      for (let k = 0; k < rows.length - 1; k++) {
        const lo = rows[k]!, hi = rows[k + 1]!
        const l = edge(j, lo[0], lo[1]), r = edge(j + 1, lo[0], lo[1])
        const u = edge(j, hi[0], hi[1]), v = edge(j + 1, hi[0], hi[1])
        if (sport) face(colors[k]!, l, r, v, u)
        else {
          // Keep most of the opening's height until midway along the wedge.
          const middle = (row: readonly [number, number]) => {
            const [t, lift] = row
            const f = t > 0 && t < 1 ? .24 + .92 * (t - .24) : t
            const mid = (n: number) => mix(dome(n, j, lift), dome(n, j + 1, lift), ridge ? j > 0 ? .39 : .61 : .5)
            return mix(mid(i), mid(i + 1), f)
          }
          const bottom = middle(lo), top = middle(hi)
          face(colors[k]!, l, bottom, top, u)
          face(colors[k]!, bottom, r, v, top)
        }
        if (sport || abs(j) !== start + 1) face(color, edge(j, lo[0], 0), l, u, edge(j, hi[0], 0))
        if (sport || abs(j + 1) !== start + 1) face(color, edge(j + 1, lo[0], 0), edge(j + 1, hi[0], 0), v, r)
      }
    }
    const belt = [[109, 125, 88], [125, 144, 88], [125, 144, 95], [125, 144, 118],
      [125, 144, 125], [109, 125, 125], [109, 125, 88]] as const
    function band(i: number, j: number) {
      const [r, d, y] = belt[i]!, a = (j - 8) * .27
      return mm(r * sin(a), y + 5 * cos(a), d * cos(a))
    }
    grid(belt.length, 16, band, i => i === 2 ? strap : trim, false, false)
    for (const j of [0, 16]) {
      const end = [0, 1, 4, 5].map(i => band(i, j))
      face(trim, ...(j ? end.reverse() : end))
    }

    for (const s of [-1, 1]) {
      const pad = starter ? 0x444754 : ridge ? black : navy
      const padRows = [[7, 0, 0], [12, 18, 31], [39, 26, 52], [46, 27, 53],
        [58, 27, 54], [98, 26, 55], [110, 0, 0]] as const
      grid(padRows.length, 12, (i, _, a) => {
        const [y, w, d] = padRows[i]!
        return mm(s * 94 + w * sin(a), y + (i >= 2 && i <= 4 ? 24 * cos(a) : 0), d * cos(a))
      }, (i, j) => ridge && (j >= 1 && j <= 4 || j >= 7 && j <= 10) && (i === 2 || i === 3)
        ? i === 2 ? gold : ice : i === 0 ? navy : pad)
      if (pro) ball(steel, s * .118, .057, 0, .006, .007, .007, 6, false)
      const clip = ridge ? black : pro ? steel : rim
      lathe(clip, [[.077, 0, 0, -.077], [.08, .02, .023, -.077], [.132, .02, .023, -.077],
        [.135, 0, 0, -.077]], 8, false, s * .112)
      if (ridge) for (const y of [.095, .119]) ball(gold, s * .132, y, -.077, .005, .007, .007, 6, false)
    }

    // Top and bottom rail stations share the lens boundary, including the nose bridge.
    const outer = [[0, 153, 92], [15, 153, 92], [35, 152, 69], [86, 149, 71],
      [109, 134, 84], [117, 127, 91]] as const
    const inner = [[0, 139, 106], [21, 139, 106], [41, 138, 84], [81, 135, 85],
      [97, 126, 93], [103, 120, 98]] as const
    function visor(k: number, top: boolean, t: number, depth: number) {
      const a = outer[abs(k)]!, b = inner[abs(k)]!, index = top ? 1 : 2
      const x = Math.sign(k) * (a[0] + (b[0] - a[0]) * t)
      return mm(x, a[index] + (b[index] - a[index]) * t, -158 + .0051 * x * x + depth)
    }
    const rails = [[0, 19], [0, 3], [.24, 0], [.88, 0], [1, 4]] as const
    grid(rails.length, 22, (i, j) => visor(j <= 10 ? j - 5 : 16 - j, j <= 10, rails[i]![0], rails[i]![1]),
      i => i === 0 || ridge && i === 1 ? black : rim)
    for (let j = -5; j < 5; j++) {
      const a = visor(j, true, 1, 4), b = visor(j + 1, true, 1, 4)
      const c = visor(j + 1, false, 1, 4), d = visor(j, false, 1, 4)
      const blue = starter ? 0x497ba6 : sport ? 0x268bcb : 0x0087ea
      face(j === 2 ? starter ? 0xa0c9ea : 0xdaf7ff : blue, a, b, c)
      face(j === -3 ? starter ? 0x76a6c8 : ice : blue, a, c, d)
      face(navy, visor(j, false, 0, 19), visor(j + 1, false, 0, 19),
        visor(j + 1, true, 0, 19), visor(j, true, 0, 19))
    }
  })
}
