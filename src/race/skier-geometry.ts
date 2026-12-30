import * as T from 'three'
import { FIGURE as f } from './config'
import { navy, racerColor, snow, steel, type GearLook } from './gear-look'
import { DEFAULT_LOOK, LOOK_PARTS, type Look } from '../skier/look'
import { shape, type Ring } from './figure-shape'
import { head } from './head'
import { helmet } from './helmet'
import { cuff, ski } from './ski'

const jacket = -1, trousers = -2, basket = -7

// Negative red selects a palette entry, so all seven bibs can share the same geometry.
export function suitMaterial(id: number, look: GearLook) {
  const suit = racerColor(id, look)
  const palette = (id ? [suit, navy, navy, snow, suit, navy, suit] :
    [suit, look.suit.legs, look.skis.deck, look.boots.shell,
      look.helmet.shell, look.helmet.strap, look.poles.basket]).map(hex => new T.Color(hex))
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: .64, fog: false })
  material.onBeforeCompile = shader => {
    shader.uniforms.kit = { value: palette }
    shader.vertexShader = 'uniform vec3 kit[7];\n' + shader.vertexShader.replace('#include <color_vertex>',
      '#include <color_vertex>\nif (color.r < 0.0) vColor.rgb = kit[int(-color.r) - 1] * color.g;')
  }
  return material
}

const { sin, cos, PI, abs } = Math

function torso({ yoke, zip }: GearLook['suit']) {
  const elite = yoke === 'piping', pro = yoke === 'panels', rival = yoke === 'stripe'
  return shape(({ grid, lathe }) => {
    const rings: Ring[] = [[-.09, .144, .117, 0, 0, .05], [-.089, .172, .132, 0, 0, .048],
      [-.078, .19, .145, 0, 0, .041], [-.052, .204, .158, 0, 0, .027],
      [-.012, .211, .164], [.04, .213, .159], [.055, .21, .157], [.155, .192, .142],
      [.17, .19, .14], [.29, .214, .16], [.305, .217, .162, 0, rival ? .04 : .085],
      [rival ? .373 : .32, .222, .165, 0, rival ? .04 : .085], [.435, .225, .154],
      [.48, .193, .121], [.51, .109, .1], [.516, .108, .099],
      [.549, .1, .092], [.555, .084, .084], [.554, 0]]
    // Stations measured from the centre zip, mirrored across the back.
    const angles = [.046, .28, .52, .74, .782, .95, 1.17, 1.42, 1.65, 1.89, 2.14, 2.39, 2.64, 2.89, PI]
    const n = angles.length
    grid(rings.length, 2 * n - 1, (i, j) => {
      const [y, r, d = r, , rise = 0, curve = 0] = rings[i]!
      const k = j < n ? j : 2 * n - 2 - j
      let a = angles[k]!
      if (pro && (k === 3 || k === 4)) a += i <= 6 ? .15 : -.15
      if (j < n) a = -a
      return [r * sin(a), y + rise * abs(sin(a)) + curve * sin(a) ** 2, -d * cos(a)]
    }, (i, j) => {
      const k = Math.min(j, 2 * n - 3 - j)
      if (j === 2 * n - 2 && i >= 4 && zip) return zip
      if (i >= 14) return elite && i === 16 ? zip : yoke === 'white' ? snow : rival ? navy : jacket
      if (rival && i === 10 || yoke === 'white' && i >= 10) return snow
      if (elite && (i === 10 || k === 3 && i >= 4 && i < 10)) return zip
      if (pro) {
        if (k === 3 && i === 6) return steel
        if (k >= 3 && k <= 9 && i < 10) return navy
        if (k >= 3 && k <= 9 && i >= 11) return snow
      }
      return jacket
    }, true)
    lathe(navy, [[.545, .071], [.568, .061, .061, -.008], [.604, .051, .051, -.012],
      [.604, 0]], 16, true)
  })
}

function limb(suit: GearLook['suit'], part: 'thigh' | 'shin' | 'arm' | 'sleeve', top: number, end: number,
  boots?: GearLook['boots']) {
  const leg = part === 'thigh' || part === 'shin'
  const length = leg ? f[part] : part === 'arm' ? f.upperArm : f.forearm
  const { yoke, stripe, zip, pads } = suit
  const elite = yoke === 'piping', pro = yoke === 'panels'
  return shape(tools => {
    const { grid, lathe } = tools
    const rings: Ring[] = [[-length * .78, end * 1.04], [-length * .32, top * 1.03]]
    for (let i = 0; i <= 3; i++) {
      const a = i * PI / 6
      rings.unshift([-length - end * sin(a), end * cos(a)])
      rings.push([top * sin(a), top * cos(a)])
    }
    if (boots) {
      const y = boots.height - f.ankle - length
      rings.splice(0, 5, [y - .06, .051], [y, .06], [y + .035, .077])
    }
    if (part === 'sleeve') rings.splice(4, 1, [-.29, .053], [-.268, .055])
    if (part === 'arm') rings.splice(5, 0, [pro ? -.11 : -.18, .073, .073, 0, -.04])
    const angles = [0, .42, .84, 1.26, 1.34, 1.8, 1.88, 2.3, 2.72, PI, 3.59, 4.04, 4.49, 4.94, 5.39, 5.84]
    grid(rings.length, angles.length, (i, j) => {
      const [y, r, , , rise = 0] = rings[i]!, a = angles[j]!
      return [r * sin(a), y + rise * abs(sin(a)), r * cos(a)]
    }, (i, j) => {
      if (part === 'sleeve' && i === 4 && (elite || yoke === 'white')) return elite ? zip : navy
      if (stripe && (leg || elite) && j === 4) return stripe
      if (elite && (j === 3 || j === 5)) return zip
      if (part === 'arm' && i >= 5 && (pro || yoke === 'white')) return snow
      return leg ? trousers : part === 'sleeve' && pro ? navy : jacket
    }, true)
    if (boots) {
      cuff(tools, boots)
      if (pads) lathe(i => elite && i === 1 ? zip : navy,
        [[-.117, 0, 0, -.061], [-.061, .071, .046, -.061], [-.054, .076, .049, -.061],
          [.005, .083, .053, -.061], [.069, .061, .036, -.061], [.089, 0, 0, -.061]], 12, true)
    }
  })
}

function glove({ shaft, grip, band, pattern, flare }: GearLook['poles']) {
  return shape(({ lathe, ball, grid }) => {
    const base = -f.pole, split = pattern === 'split', elite = pattern === 'inlay'
    lathe(i => i === 0 ? elite ? grip : steel : i === 2 ? navy : basket,
      [[base, 0], [base + .072, .014], [base + .076, .055], [base + .09, .055],
        [base + .103, .035], [base + .108, .015]], 8)
    const heights = [base + .108, -.97, -.91, -.69, -.64, -.34, -.28, -.15]
    grid(heights.length, 8, (i, _, a) => [.015 * sin(a),
      heights[i]! + (split && (i === 3 || i === 4) ? .028 * sin(a) : 0), .015 * cos(a)],
    (i, j) => split ? i < 3 ? navy : i === 3 ? snow : shaft :
      pattern !== 'plain' && (i === 1 || i === 5) ? elite ? grip : band :
        elite && (j === 0 || j === 4) ? band : shaft)
    lathe(i => elite && (i === 2 || i === 3) ? shaft : split && i === 0 ? steel : grip,
      [[-.15, .015], [-.138, flare], [-.116, flare], [-.09, .026], [.081, .029],
        [.1, .04], [.119, .034], [.126, 0]], 8)
    ball(navy, 0, 0, .014, .061, .078, .065, 10)
    ball(steel, -.046, .023, -.019, .029, .043, .031, 8)
    grid(11, 5, (i, _, a) => {
      const t = 2 * PI * i / 10, r = .065 + .009 * cos(a)
      return [-.012 * sin(a), .018 + r * cos(t) - .041 * sin(t), .068 + r * sin(t)]
    }, navy)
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
export function geometry({ suit, helmet: cap, skis, boots, poles }: GearLook, cache = shared, face: Look = DEFAULT_LOOK, bare = false) {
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
    head: get([bare, ...LOOK_PARTS.map(k => face[k])].join('/'), () => head(face, bare)),
    helmet: bare ? undefined : get(cap.id, () => helmet(cap)),
    ski: get(skis.id + boots.id, () => ski(skis, boots)),
    glove: get(poles.id, () => glove(poles)),
    thigh: get('thigh' + suit.id, () => limb(suit, 'thigh', .099, .087)),
    shin: get('shin' + suit.id + boots.id, () => limb(suit, 'shin', .089, .071, boots)),
    arm: get('arm' + suit.id, () => limb(suit, 'arm', .078, .061)),
    sleeve: get('sleeve' + suit.id, () => limb(suit, 'sleeve', .064, .046)),
    shadow: get('shadow', () => new T.CircleGeometry(1, 48)),
  }
}
