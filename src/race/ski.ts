import { FIGURE as f } from './config'
import { black, gold, ice, navy, red, snow, type GearLook } from './gear-look'
import { shape, type Ring, type Tools } from './figure-shape'

const boot = -4, deck = -3
type Boots = GearLook['boots']

// The buckle frame and its recessed centre follow the same curved strap.
function buckle({ grid }: Tools, { strap, metal }: Boots, lower: Ring, upper: Ring) {
  const rows = [[0, 0], [0, .006], [.21, .008], [.79, .008], [1, .006], [1, 0]] as const
  // Split the two forward facets without changing the profile where they meet the boot.
  const stations = [0, 1, 2, 3, 4, 5, 5.32, 6, 6.68, 7, 8, 9, 10, 11]
  grid(rows.length, stations.length, (i, j) => {
    const [t, lift] = rows[i]!, k = stations[j]!
    const mix = (n: number) => (lower[n] ?? 0) * (1 - t) + (upper[n] ?? 0) * t
    const a = Math.floor(k) * Math.PI / 6, b = a + Math.PI / 6
    const factor = (fn: (v: number) => number) => fn(a) + (fn(b) - fn(a)) * (k % 1)
    const raise = lift && j >= 5 && j <= 9 ? lift + (j === 7 && (i === 2 || i === 3) ? 0 : .009) : lift
    return [(mix(1) + raise) * factor(Math.sin), mix(0), mix(3) + (mix(2) + raise) * factor(Math.cos)]
  }, (i, j) => j >= 5 && j <= 8 ? i === 2 && (j === 6 || j === 7) ? navy : metal : strap)
}

export function cuff(tools: Tools, boots: Boots) {
  const { height, cuff, buckles, trim } = boots
  const y = -f.shin, top = y + height - f.ankle
  const elite = trim === gold
  const low: Ring = [top - .083, .085, .094], high: Ring = [top - .037, .089, .097]
  tools.lathe(i => i === 0 || buckles === 3 && i === 2 || elite && i === 1 ? navy :
    elite && i === 2 ? gold : cuff, [[y - .048, 0], [y - .02, .069, .077], [y + .046, .08, .09],
    [y + .055, .082, .091], low])
  buckle(tools, boots, low, high)
  tools.lathe(i => i === 2 ? navy : buckles === 3 ? navy : cuff,
    [high, [top, .09, .098], [top, .077, .083], [top - .023, 0, 0]])
  if (elite) for (const s of [-1, 1])
    tools.ball(gold, s * .08, y + .03, 0, .009, .016, .016, 8, false)
}

function foot(tools: Tools, boots: Boots) {
  const { trim, buckles } = boots
  const a: Ring = [.105, .079, .18, -.042], b: Ring = [.139, .078, .149, -.033]
  const c: Ring = [.148, .077, .124, -.022], d: Ring = [.169, .076, .102, -.009]
  tools.lathe((i, j) => i < 3 ? navy : i === 4 && trim && (j === 2 || j === 3 || j === 8 || j === 9) ? trim : boot,
    [[.041, 0], [.042, .077, .19, -.04], [.065, .082, .196, -.04],
      [.07, .078, .19, -.04], [.084, .08, .191, -.04, .009], a])
  buckle(tools, boots, a, b)
  if (buckles === 3) {
    tools.lathe(boot, [b, c])
    buckle(tools, boots, c, d)
  } else tools.lathe(trim === gold ? navy : boot, [b, c, d])
  tools.lathe(buckles === 3 ? navy : boot, [d, [.195, .067, .079], [.211, 0]])
}

export function ski({ shape: tip, edge, band, binding, id }: GearLook['skis'], boots: Boots) {
  return shape(tools => {
    const { grid, lathe, face } = tools
    const elite = tip === 'taper', pro = tip === 'race', rival = id === 'skis-rival'
    const width = tip === 'wide' ? .081 : pro ? .063 : .072
    const tail = elite ? .052 : .064
    const slant = pro || elite ? .092 : .047
    const end = tip === 'round' ? 0x818693 : tip === 'wide' ? snow : deck
    const accent = elite ? 0xc5eeff : pro ? snow : band
    // Each station spans both edges. The last field paints the following interval.
    const stations = [
      [-1.04, .012, .148, 0, edge], [-1.035, width * .52, .12, 0, tip === 'round' ? navy : deck],
      [-1.01, width * .84, .079, 0, tip === 'round' ? navy : deck], [-.97, width, .043, 0, deck],
      [-.92, width, .018, 0, deck], [-.85, width, .004, 0, pro ? navy : deck],
      [-.727, .068, 0, slant, pro ? deck : band],
      [-.65, .066, 0, slant, band], [-.57, .064, 0, slant, tip === 'wide' ? snow : accent],
      [-.54, .062, 0, slant, deck], [-.414, .058, 0, pro ? slant : 0, pro ? navy : deck], [-.24, .05, 0, 0, deck], [.1, .048, 0, 0, deck],
      [pro ? .31 : .39, .053, 0, slant, band], [.475, .055, 0, slant, accent], [.508, .056, 0, slant, deck],
      [.683, tail, 0, slant, pro ? navy : end], [.834, tail, .003, 0, edge], [.846, tail, .004, 0, edge],
    ] as const
    const outline = [1, .9, -.9, -1, -1, 1]
    function point(i: number, j: number): [number, number, number] {
      const [z, w, y, shift] = stations[i]!, x = outline[j]!
      return [x * w, y + (j < 4 ? .024 : 0), z - shift * x]
    }
    grid(stations.length, 6, point, (i, j) => j >= 3 || elite && j !== 1 ? edge :
      rival ? i === 2 || i === 16 ? snow : deck : stations[i]![4])
    for (const i of [0, stations.length - 1]) {
      const corners = [0, 3, 4, 5].map(j => point(i, j))
      face(edge, ...(i ? corners : corners.reverse()))
    }
    lathe(navy, [[.02, 0], [.022, .061, .233, -.036], [.046, .066, .232, -.036], [.048, 0]], 12)
    for (const z of [-.23, .15]) {
      const profile = [[.021, 0], [.022, 1], [.046, 1], [.086, .94], [.108, .73], [.108, 0]] as const
      const block = [[0, 1], [.8, 1], [1, .7], [1, -.7], [.8, -1], [0, -1],
        [-.8, -1], [-1, -.7], [-1, .7], [-.8, 1]] as const
      grid(profile.length, block.length, (i, j) => {
        const [y, scale] = profile[i]!, [x, d] = block[j]!
        const size = z < 0 ? .62 : 1
        return [x * .054 * scale * size, .021 + (y - .021) * size, z + d * .047 * scale * size]
      }, (i, j) => i < 2 ? navy : i === 4 && (pro || elite) ? pro ? red : black :
        elite && (j === 4 || j === 5) ? ice : binding)
    }
    foot(tools, boots)
  })
}
