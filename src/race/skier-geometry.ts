import * as T from 'three'
import { FIGURE as f } from './config'
import { navy, snow, steel, type GearLook } from './gear-look'

const jacket = -1, trousers = -2, deck = -3, boot = -4, shell = -5, strap = -6, basket = -7
const rivals = [0x0958d4, 0x388646, 0xf2b90c, 0x7135be, 0x07889c, 0x80542e, 0xce318e]

// Negative red selects a palette entry, so all seven bibs can share the same geometry.
export function suitMaterial(id: number, look: GearLook) {
  const suit = rivals[id - 1]!
  const palette = (id ? [suit, suit, navy, navy, suit, navy, suit] :
    [look.suit.body, look.suit.legs, look.skis.deck, look.boots.shell,
      look.helmet.shell, look.helmet.strap, look.poles.basket]).map(hex => new T.Color(hex))
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: .64, fog: false })
  material.onBeforeCompile = shader => {
    shader.uniforms.kit = { value: palette }
    shader.vertexShader = 'uniform vec3 kit[7];\n' + shader.vertexShader.replace('#include <color_vertex>',
      '#include <color_vertex>\nif (color.r < 0.0) vColor.rgb = kit[int(-color.r) - 1];')
  }
  return material
}

type Ring = [height: number, radius: number, depth?: number, offset?: number, rise?: number, curve?: number]
const { sin, cos, PI } = Math

// Join elliptical cross sections directly into one indexed mesh per moving part.
function builder() {
  const points: number[] = [], colors: number[] = [], indices: number[] = []
  const tint = new T.Color()
  function surface(rows: number, sides: number, point: (row: number, angle: number) => [number, number, number, number],
    start = 0, arc = 2 * PI) {
    const count = arc === 2 * PI ? sides : sides + 1
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < count; j++) {
        const [x, y, z, color] = point(i, start + j * arc / sides)
        const a = points.length / 3, b = a + (j + 1 === count ? 1 - count : 1)
        points.push(x, y, z)
        if (color < 0) colors.push(color, 0, 0)
        else tint.setHex(color).toArray(colors, colors.length)
        if (i && j < sides) indices.push(a - count, b - count, a, a, b - count, b)
      }
    }
  }
  function lathe(color: number, rings: Ring[], sides = 16, curve = 0) {
    surface(rings.length, sides, (i, angle) => {
      const [y, r, d = r, z = 0, rise = 0, bend = curve] = rings[i]!
      return [r * sin(angle), y + bend * sin(angle) ** 2 + rise * Math.abs(sin(angle)), z + d * cos(angle), color]
    })
  }
  function panel(color: number, rings: Ring[], angle: number, width: number, lift = .003) {
    surface(rings.length, Math.ceil(width * 5), (i, a) => {
      const [y, r, d = r, z = 0] = rings[i]!
      return [(r + lift) * sin(a), y, z + (d + lift) * cos(a), color]
    }, angle - width / 2, width)
  }
  function ball(color: number, x: number, y: number, z: number, w: number, h: number, d: number, sides = 10) {
    const steps = sides / 2
    surface(steps + 1, sides, (i, angle) => {
      const a = PI * (i / steps - .5), r = cos(a)
      return [x + w * r * sin(angle), y + h * sin(a), z + d * r * cos(angle), color]
    })
  }
  return { lathe, ball, surface, panel, points, indices, colors }
}

function shape(build: (tools: ReturnType<typeof builder>) => void) {
  const tools = builder()
  build(tools)
  const { points, colors, indices } = tools
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

function torso({ yoke, zip }: GearLook['suit']) {
  return shape(({ lathe, panel }) => {
    // Roll the hem into the seat, cutting higher over the sides of the hips.
    const hem: Ring[] = [[-.09, .144, .117, 0, 0, .05], [-.089, .172, .132, 0, 0, .048],
      [-.078, .19, .145, 0, 0, .041], [-.052, .204, .158, 0, 0, .027]]
    const waist: Ring[] = [[-.012, .211, .164], [.04, .213, .159], [.17, .19, .14], [.29, .214, .16]]
    const chest: Ring = [.39, .226, .166]
    const shoulder: Ring[] = [[.44, .225, .151], [.48, .193, .121], [.524, .095, .08], [.524, 0]]
    const seam: Ring = yoke === 'panels' ? [.425, .226, .158, 0, -.055] : [.31, .217, .162, 0, .092]
    if (yoke === 'white' || yoke === 'panels') {
      lathe(jacket, [...hem, ...waist, seam], 24)
      lathe(snow, [seam, ...shoulder], 24)
    } else {
      lathe(jacket, [...hem, ...waist, chest, ...shoulder], 24)
      if (yoke === 'stripe') lathe(snow, [[.305, .213, .158], [.316, .227, .166],
        [.373, .237, .171], [.388, .224, .156]], 24, .04)
      else lathe(zip, [[.313, .228, .168, 0, .089], [.333, .229, .17, 0, .089]], 24)
    }
    for (const side of [-1, 1]) {
      if (yoke === 'panels') panel(navy, [...waist, [.365, .226, .159]], side * PI / 2, 1.28)
      if (yoke === 'piping') panel(zip, [...waist, chest], side * 2.22, .055)
    }
    if (zip) panel(zip, [...waist, chest, ...shoulder.slice(0, 3)], PI, .086, .007)
    lathe(yoke === 'white' ? snow : zip ? jacket : navy,
      [[.49, .099], [.511, .108, .099], [.549, .1, .092], [.555, .084], [.554, 0]])
    lathe(navy, [[.545, .073], [.621, .069]])
  })
}

function limb(suit: GearLook['suit'], part: 'thigh' | 'shin' | 'arm' | 'sleeve', top: number, end: number) {
  const leg = part === 'thigh' || part === 'shin'
  const length = leg ? f[part] : part === 'arm' ? f.upperArm : f.forearm
  const { yoke, stripe, zip, pads } = suit
  return shape(({ lathe, ball, panel }) => {
    const rings: Ring[] = [[-length * .78, end * 1.04], [-length * .32, top * 1.03]]
    for (let i = 0; i <= 4; i++) {
      const angle = i * PI / 8
      rings.unshift([-length - end * sin(angle), end * cos(angle)])
      rings.push([top * sin(angle), top * cos(angle)])
    }
    if (part === 'arm' && (yoke === 'white' || yoke === 'panels')) {
      const seam: Ring = yoke === 'white' ? [-.186, .071, .071, 0, -.05] : [-.106, .08, .08, 0, -.058]
      lathe(jacket, [...rings.slice(0, 6), seam], 16)
      lathe(snow, [seam, ...rings.slice(6)], 16)
    } else lathe(leg ? trousers : part === 'sleeve' && yoke === 'panels' ? navy : jacket, rings, leg ? 18 : 14)
    if (part === 'sleeve' && zip) lathe(yoke === 'piping' ? zip : navy, [[-.29, .052], [-.28, .055], [-.24, .057]])
    if (stripe && (leg || yoke === 'piping')) {
      const seam = rings.slice(3, 9)
      panel(stripe, seam, PI / 2, .44)
      if (yoke === 'piping') panel(zip, seam, 1.83, .095)
    }
    if (pads && part === 'shin') {
      ball(navy, 0, -.014, -.061, .083, .103, .053, 12)
      if (yoke === 'piping') panel(zip, [[-.06, .072, .046, -.061], [-.052, .078, .051, -.061]], PI, 2.5)
    }
  })
}

function helmet({ rear, rim, vents, ridge, shell: front }: GearLook['helmet']) {
  return shape(({ lathe, ball, surface, panel }) => {
    ball(0xe99b71, 0, .085, -.058, .087, .093, .082, 14)
    const cap: Ring[] = [[.025, 0], [.049, .072, .079, .041], [.07, .105, .115, .026],
      [.12, .119, .136, .009], [.151, .119, .136], [.177, .112, .13], [.2, .099, .116],
      [.22, .078, .095], [.236, .048, .06], [.244, 0]]
    lathe(shell, cap, 28)
    if (rear !== front) panel(rear, cap.slice(2, 8), 0, 3.35)
    for (const side of [-1, 1]) {
      ball(navy, side * .096, .078, .006, .025, .062, .056)
      if (vents === 3 && !ridge) panel(navy, cap.slice(2, 5), side * 1.27, 1.35)
      for (let i = 0; i < vents; i++) {
        const a = side * (vents === 2 ? 1.05 : 1.52)
        const [y, r, d] = cap[4 + i]!
        const [h, w, depth] = cap[5 + i]!
        const slit: Ring[] = [[y, r, d], [(y + h) / 2, (r + w) / 2, (d! + depth!) / 2]]
        panel(ridge ? 0x87deff : 0x070e22, slit, a, vents === 2 ? .54 : .89, .005)
        if (ridge) {
          const lip: Ring = [h - .004, w + .009, depth! + .01]
          panel(rim, [slit[1]!, lip], a, 1.07, .005)
          panel(shell, [lip, [h + .005, w, depth]], a, 1.07, .005)
        }
      }
    }
    lathe(strap, [[.092, .111, .128, .017], [.097, .122, .141, .017],
      [.13, .124, .142, .01], [.136, .116, .132, .01]], 24, .009)
    if (vents === 2 || ridge) for (const y of [.096, .128])
      lathe(rim, [[y, .125, .151], [y + .008, .125, .151]], 24, .009)
    const visor = [rim, 0x0474aa, 0x20cbff, 0xa0f9ff, rim]
    surface(visor.length, 24, (i, angle) => {
      const front = Math.max(0, -cos(angle))
      const r = sin(i * PI / 4)
      return [(.114 + .014 * r) * sin(angle), .075 + i * .019 + .018 * front ** 12,
        cos(angle) * (.13 + r * .024) - .08 * Math.max(0, cos(angle)), visor[i]!]
    })
  })
}

function ski({ shape: tip, edge, band, binding }: GearLook['skis'], boots: GearLook['boots']) {
  return shape(({ surface, lathe, panel }) => {
    const plain = tip === 'round'
    const width = tip === 'wide' ? .081 : tip === 'race' ? .063 : .072
    const tail = tip === 'taper' ? .052 : .064
    const sections = [
      [-1.04, 0, .148], [-1.032, width * .5, .115], [-1.01, width * .8, .079], [-.97, width, .043],
      [-.92, width, .018], [-.85, width, .004], [-.76, width * .96, 0], [-.5, .058, 0],
      [-.2, .05, 0], [.08, .046, 0], [.38, .05, 0], [.67, tail, 0],
      [.75, tail, 0], [.81, tail, .004], [.84, plain ? .05 : tail, .014], [.85, plain ? 0 : tail * .95, .021],
    ] as const
    surface(sections.length, 12, (i, a) => {
      const [z, w, y] = sections[i]!
      const color = cos(a) > -.4 ? edge : plain && (i === 3 || i === 12) ? snow : deck
      return [w * sin(a), y + .012 * (1 - Math.tanh(4 * cos(a))), z, color]
    })
    if (!plain) {
      for (const z of [-.62, .49]) {
        const slant = tip === 'wide' ? .046 : .091
        const radius = z < 0 ? .05 : .045
        for (const [offset, color] of [[0, band], [.08, snow]] as const) {
          surface(2, 1, (i, x) => [x * radius, .0245,
            z + offset - x * slant + i * (color === snow && tip === 'race' ? .026 : .08), color], 1, -2)
        }
      }
      surface(2, 1, (i, x) => [x * tail * .95, .021 + i * .024, .85, edge], -1, 2)
    }
    lathe(navy, [[.024, .063, .233, -.036], [.046, .066, .232, -.036], [.048, 0]], 16)
    for (const z of [-.226, .15]) lathe(binding, [[.04, .056, .044, z], [.076, .053, .042, z],
      [.094, .043, .033, z], [.096, 0, 0, z]], 12)

    // The toe, instep and leaning cuff follow a single continuous profile.
    const { height, cuff, buckles, metal, strap } = boots
    const foot: Ring[] = [[.054, .075, .188, -.04], [.09, .077, .188, -.04],
      [.115, .076, .178, -.046], [.134, .074, .149, -.033], [.156, .072, .112, -.014],
      [.18, .074, .093, -.012], [.195, .077, .095, -.016]]
    const upper: Ring[] = [foot[6]!, [height - .016, .088, .103, -.048],
      [height, .086, .099, -.052], [height, .066, .074, -.052]]
    lathe(navy, [[.042, .073, .189, -.04], [.065, .079, .19, -.04], [.069, .076, .187, -.04]])
    lathe(boot, foot)
    lathe(cuff === snow ? boot : cuff, upper)
    if (boots.trim) for (const side of [-1, 1])
      panel(boots.trim, foot.slice(1, 3), side * 1.13, 1.46)
    function buckle(rings: Ring[]) {
      panel(strap, rings, PI, 4.75, .004)
      panel(metal, rings, PI, .91, .008)
      panel(navy, rings, PI, .28, .01)
    }
    buckle(foot.slice(2, 4))
    if (buckles === 3) buckle(foot.slice(4, 6))
    const t = .029 / (height - .211)
    buckle([[height - .045, .088 - .011 * t, .103 - .008 * t, -.048 + .032 * t], upper[1]!])
  })
}

function glove({ shaft, grip, band, pattern, flare }: GearLook['poles']) {
  return shape(({ lathe, ball, surface }) => {
    const base = -f.pole
    const split = pattern === 'split'
    lathe(steel, [[base, 0], [base + .085, .009]], 8)
    lathe(split ? navy : shaft, [[base + .065, .009], [-.65, .011]], 10)
    lathe(shaft, [[-.65, .011], [-.09, .014]], 10)
    if (pattern !== 'plain') for (const y of split ? [-.68] : [-.93, -.32])
      lathe(band, [[y, .014], [y + .064, .014]], 10)
    lathe(basket, [[base + .066, .009], [base + .07, .051], [base + .082, .052], [base + .099, .012]], 20)
    lathe(grip, [[-.143, .014], [-.118, flare], [-.087, .025], [.084, .026], [.106, flare], [.118, 0]], 12)
    ball(navy, 0, 0, .014, .061, .078, .065, 12)
    ball(steel, -.046, .023, -.019, .029, .043, .031, 8)
    surface(13, 6, (i, angle) => {
      const a = i * PI / 6, r = .078 + .008 * cos(angle)
      return [.008 * sin(angle), r * sin(a), .045 + r * cos(a), navy]
    })
  })
}

// Scene teardown visits shared resources once per mesh.
export function disposeOnce(resource: T.BufferGeometry | T.Material) {
  const dispose = resource.dispose.bind(resource)
  resource.dispose = () => {
    resource.dispose = () => {}
    dispose()
  }
}

const shared = new Map<string, T.BufferGeometry>()
export function geometry({ suit, helmet: cap, skis, boots, poles }: GearLook, cache = shared) {
  function get(key: string, create: () => T.BufferGeometry) {
    let part = cache.get(key)
    if (!part) {
      part = create()
      cache.set(key, part)
      disposeOnce(part)
      part.addEventListener('dispose', () => cache.delete(key))
    }
    return part
  }
  return {
    // Equal depth and height let the jacket pivot over the trousers in a tuck.
    pelvis: get('pelvis', () => shape(({ ball }) => ball(trousers, 0, 0, 0, .18, .156, .156, 20))),
    torso: get(suit.id, () => torso(suit)),
    helmet: get(cap.id, () => helmet(cap)),
    ski: get(skis.id + boots.id, () => ski(skis, boots)),
    glove: get(poles.id, () => glove(poles)),
    thigh: get('thigh' + suit.id, () => limb(suit, 'thigh', .099, .087)),
    shin: get('shin' + suit.id, () => limb(suit, 'shin', .089, .071)),
    arm: get('arm' + suit.id, () => limb(suit, 'arm', .078, .061)),
    sleeve: get('sleeve' + suit.id, () => limb(suit, 'sleeve', .064, .046)),
    shadow: get('shadow', () => new T.CircleGeometry(1, 48)),
  }
}
