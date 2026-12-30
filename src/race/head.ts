import * as T from 'three'
import { LOOK_OPTIONS as options, type Look } from '../skier/look'
import { navy } from './gear-look'
import { shape } from './figure-shape'

const { sin, cos, PI, sqrt } = Math
// Seat the eyes against the actual cheek facets, including the angular gaps from an ideal ellipsoid.
const skull = new T.Mesh(shape(({ ball }) => ball(0, 0, .111, -.012, .093, .106, .099, 16)))
const ray = new T.Raycaster()
function surface(x: number, y: number) {
  ray.ray.origin.set(x, y, -.2)
  ray.ray.direction.set(0, 0, 1)
  return ray.intersectObject(skull)[0]!.point.z
}

const ink = 0x211822

export function head(look: Look, bare: boolean) {
  const skin = options.skin.find(v => v.id === look.skin)!.color
  const hair = options.hairColor.find(v => v.id === look.hairColor)!.color
  const iris = options.eyeColor.find(v => v.id === look.eyeColor)!.color
  const eye = options.eyes.findIndex(v => v.id === look.eyes)
  const nose = options.nose.findIndex(v => v.id === look.nose)
  const mouth = options.mouth.findIndex(v => v.id === look.mouth)
  const lip = new T.Color(skin).multiplyScalar(.37).lerp(new T.Color(0xb12f49), .33).getHex()
  const style = look.hair
  return shape(({ grid, ball, lathe }) => {
    // The gaiter ends at a jaw ring, so the seam turns with the head.
    grid(9, 16, (i, _, a) => {
      const b = PI * (i / 8 - .5)
      return [.093 * cos(b) * sin(a), .111 + .106 * sin(b), -.012 + .099 * cos(b) * cos(a)]
    }, i => i < 2 ? navy : skin, true)
    const front = (x: number, y: number) =>
      -.012 - .099 * sqrt(Math.max(0, 1 - (x / .093) ** 2 - ((y - .111) / .106) ** 2))
    for (const s of [-1, 1]) {
      ball(skin, s * .089, .092, -.007, .014, .025, .015, 6)
      const w = [.016, .014, .022, .019, .019][eye]!
      const h = [.016, .019, .013, .009, .015][eye]!
      const r = Math.min(h * .9, .0094), clipped = eye !== 0 && eye !== 2
      const rings = [[w, h, -.004], [w, h, .0014], [r, r, .0018],
        [r * .56, r * .56, .002], [0, 0, .002]] as const
      grid(rings.length, 10, (i, _, a) => {
        const [rx, ry, depth] = rings[i]!
        const x = s * .036 + rx * sin(a)
        const lid = clipped ? r * .82 - .002 * sin(a) ** 2 : h
        const y = .115 + Math.min(lid, ry * cos(a)) + (i === 0 && cos(a) > .1 ? .002 : 0)
        return [x, y, surface(x, y) - depth]
      }, (i, j) => i === 0 ? cos((j + .5) * PI / 5) > 0 ? ink : skin : [0, 0xfffcf7, iris, ink][i]!)
      const x = s * .036 + .003, y = .118
      ball(0xffffff, x, y, surface(x, y) - .002, .0023, .0023, .001, 6)
      const brow = s * .036
      grid(5, 4, (i, _, a) => {
        const t = i / 2 - 1, x = brow + .021 * t
        const y = .143 - .006 * t * t - s * t * .002 - .0035 * sin(a)
        return [x, y, front(x, y) + .006 * cos(a) + (i === 0 || i === 4 ? .008 : 0)]
      }, skin <= 0x87502f && hair <= 0x5a3520 ? new T.Color(hair).multiplyScalar(.25).getHex() : hair)
      if (eye === 4) for (const t of [.6, .85]) {
        const x = s * (.036 + w * t), y = .115 + Math.min(r * .79, h * sqrt(1 - t * t))
        grid(2, 4, (i, _, a) => [x + s * .009 * i + .002 * sin(a) * (1 - i),
          y + .008 * i, surface(x, y) - .001 + .002 * cos(a) * (1 - i)], ink)
      }
    }
    const width = [.010, .011, .015, .020, .012][nose]!
    const depth = [.011, .018, .019, .015, .024][nose]!
    const tip = nose === 4 ? .074 : .081
    lathe(skin, [[tip - .009, 0, 0, -.098], [tip - .005, width, depth * .72, -.103],
      [tip + .003, width * .92, depth, -.103], [nose === 1 ? .108 : .095, width * .55, .012, -.103],
      [.117, 0, 0, -.101]], 8, true)
    const span = [.025, .032, .024, .012, .024][mouth]!
    const thick = [.004, .011, .003, .005, .008][mouth]!
    grid(7, 10, (i, _, a) => {
      const t = i / 3 - 1, x = span * t
      const y = .048 + [.009, .012, 0, .008, .003][mouth]! * t * t -
        thick * sin(a) * (1 - .78 * t * t)
      return [x, y, front(x, y) + (i === 0 || i === 6 ? .007 : .006 * cos(a) + .001)]
    }, (i, j) => mouth === 1 && i > 0 && i < 5 && (j === 4 || j === 5) ? 0xfff5ed : lip, true)

    if (style === 'hair-none') return
    const long = style === 'hair-long', bob = style === 'hair-bob'
    if (bare && (long || bob)) {
      // Return the hem inside the hairline, then sweep the outer surface to the crown.
      grid(10, 20, (i, _, a) => {
        const back = cos(a), fringe = T.MathUtils.smoothstep(-back, .22, .64)
        const edge = (long ? -.044 - .06 * Math.max(0, back) : .03) * (1 - fringe) +
          (.165 + .005 * sin(4 * a)) * fringe
        const reach = long ? Math.max(0, back) ** 2 : 0
        const radius = [0, .084, .096, .102, .113, .105, .092, .073, .043, 0][i]!
        const y = [.112, edge + .009, edge, edge + .012 - .009 * fringe,
          (.106 + .071 * fringe), .181, .201, .215, .23, .236][i]!
        const r = radius * (1 - .135 * fringe * (i < 6 ? 1 : i === 6 ? .6 : 0))
        return [r * sin(a), y, -.009 + r * back + reach * [0, .078, .079, .075, .023, 0, 0, 0, 0, 0][i]!]
      }, hair, true)
    } else if (bare) {
      const curly = style === 'hair-curly'
      grid(6, curly ? 12 : 14, (i, _, a) => {
        const edge = .115 - .055 * cos(a) + (style === 'hair-short' || curly ? .014 * sin(3 * a) : 0)
        const b = Math.asin((edge - .111) / .12)
        const t = b + (PI / 2 - b) * Math.max(0, i - 1) / 4
        const r = cos(t) * (i === 0 ? 0 : .104)
        return [r * sin(a), i ? .111 + .12 * sin(t) : .111, -.01 + r * 1.08 * cos(a)]
      }, hair, true)
      // Centre the lower curls inside the cap, stepping up around the temples.
      if (curly) for (let j = 0; j < 12; j++) {
        const crown = j === 11, upper = j >= 7
        const a = upper ? (j - 7) * PI / 2 : (j - 3) * PI / 4
        const y = crown ? .207 : upper ? .183 - .015 * cos(a) : .14 - .04 * cos(a)
        const r = crown ? 0 : upper ? .055 : .082 - .021 * Math.max(0, -cos(a))
        const size = .047 + .002 * sin(j * 4)
        grid(4, 8, (i, _, t) => {
          const b = PI * (i / 3 - .5)
          return [r * sin(a) + size * cos(b) * sin(t), y + size * (cos(a) < -.6 && !crown ? .61 : 1) * sin(b),
            -.011 + r * cos(a) + size * cos(b) * cos(t)]
        }, hair, true)
      }
    } else if (long || bob) {
      lathe(hair, long ? [[-.102, 0, 0, .157], [-.093, .071, .025, .152],
        [-.049, .091, .034, .135], [.003, .09, .038, .106], [.032, .073, .033, .081],
        [.037, 0, 0, .075]] : [[.012, 0, 0, .078], [.018, .063, .024, .081],
        [.033, .072, .032, .078], [.037, 0, 0, .072]], 16, true)
    }
    if (style === 'hair-ponytail') {
      const y = bare ? .158 : .034, z = bare ? .075 : .089
      lathe(i => i === 4 ? 0x355381 : hair, [[y - .151, 0, 0, .184],
        [y - .13, .017, .016, .18], [y - .085, .032, .029, .17],
        [y - .046, .029, .027, .155], [y - .024, .017, .018, .134],
        [y - .014, .017, .018, .122], [y, .021, .025, z], [y + .003, 0, 0, z]], 10, true)
    }
  })
}
