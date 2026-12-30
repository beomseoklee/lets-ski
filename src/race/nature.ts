import * as T from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { NATURE as n } from './config'
import { createRng } from './rng'

type Random = () => number
type Color = T.Color
type Kind = 'tree' | 'rock' | 'stump' | 'log'
const { lerp, smoothstep } = T.MathUtils
const tau = 2 * Math.PI

const snow = new T.Color(0xf7fbff), shade = new T.Color(0xc4d9f2)
const mix = (a: Color, b: Color, t: number) => a.clone().lerp(b, Math.min(1, Math.max(0, t)))
const between = (random: Random, a: number, b: number) => lerp(a, b, random())

/** Collects smooth surfaces into one indexed, vertex-coloured geometry. */
function build() {
  const points: number[] = [], colors: number[] = [], indices: number[] = []
  /** Rows run along v. A wrapped surface closes on itself around u without a seam. */
  function surface(rows: number, cols: number, vertex: (v: number, u: number) => [number, number, number, Color], wrap = true) {
    const start = points.length / 3
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const [x, y, z, c] = vertex(i / (rows - 1), j / (wrap ? cols : cols - 1))
        points.push(x, y, z)
        colors.push(c.r, c.g, c.b)
        const next = wrap ? (j + 1) % cols : j + 1
        if (!i || next === cols) continue
        const a = start + (i - 1) * cols + j, b = start + (i - 1) * cols + next
        const c2 = start + i * cols + j, d = start + i * cols + next
        indices.push(a, b, c2, b, d, c2)
      }
    }
  }
  /** A tapering branch. Shallow ones carry snow along the top. */
  function limb(from: T.Vector3, to: T.Vector3, r0: number, r1: number, sides: number, bark: Color, frost = 0, bend = 0) {
    const along = to.clone().sub(from)
    const direction = along.clone().normalize()
    const side = new T.Vector3(direction.z, 0, -direction.x)
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0)
    side.normalize()
    const up = new T.Vector3().crossVectors(direction, side).normalize()
    if (up.y < 0) { up.negate(); side.negate() }
    const p = new T.Vector3()
    const shallow = 1 - Math.abs(direction.y)
    surface(bend ? 5 : 2, sides, (v, u) => {
      const a = u * tau, r = lerp(r0, r1, v)
      const top = Math.max(0, Math.sin(a))
      p.copy(from).addScaledVector(along, v).addScaledVector(up, bend * Math.sin(Math.PI * v) + r * Math.sin(a))
        .addScaledVector(side, r * Math.cos(a))
      return [p.x, p.y, p.z, mix(bark, snow, smoothstep(top * (.4 + shallow), .75, .95) * frost)]
    })
  }
  function geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    g.setIndex(indices)
    g.computeVertexNormals()
    return g
  }
  return { surface, limb, geometry }
}

/** Smooth noise around zero, periodic in nothing, cheap enough for a few thousand vertices. */
function noise(random: Random, frequency: number) {
  const waves = Array.from({ length: 7 }, (_, i) => {
    const d = new T.Vector3(random() - .5, random() - .5, random() - .5).normalize()
    return { d: d.multiplyScalar(frequency * (.6 + i * .3)), phase: random() * tau, size: 1 / (1.6 + i * .5) }
  })
  return (x: number, y: number, z: number) =>
    waves.reduce((sum, { d, phase, size }) => sum + size * Math.sin(x * d.x + y * d.y + z * d.z + phase), 0) / 2
}

interface Conifer {
  height: number, clear: number, crown: number // in trunk radii
  tiers: number, taper: number, droop: number, lobes: number, notch: number, ragged: number
  snow: number, dark: number, light: number
}
// Snow-laden pine, broad spruce, slim fir, old ragged pine, young fir, wind-worn spruce.
const conifers: Conifer[] = [
  { height: 19, clear: 2.9, crown: 5, tiers: 7, taper: .82, droop: .46, lobes: 8, notch: .34, ragged: .16, snow: .95, dark: 0x174a3c, light: 0x3b7f58 },
  { height: 21, clear: 2.5, crown: 5, tiers: 8, taper: .95, droop: .34, lobes: 9, notch: .42, ragged: .2, snow: .55, dark: 0x1a5038, light: 0x4a8f52 },
  { height: 23, clear: 2.7, crown: 3.3, tiers: 10, taper: .8, droop: .62, lobes: 7, notch: .36, ragged: .14, snow: .6, dark: 0x14463f, light: 0x33786a },
  { height: 22, clear: 7.5, crown: 4.8, tiers: 5, taper: .5, droop: .2, lobes: 6, notch: .55, ragged: .34, snow: .5, dark: 0x274f31, light: 0x64904a },
  { height: 12, clear: 2, crown: 4.1, tiers: 5, taper: .9, droop: .36, lobes: 8, notch: .3, ragged: .14, snow: .72, dark: 0x1e5a42, light: 0x57a067 },
  { height: 18, clear: 3, crown: 4.4, tiers: 6, taper: .7, droop: .52, lobes: 7, notch: .5, ragged: .4, snow: .38, dark: 0x213f35, light: 0x4d7752 },
]

function conifer(spec: Conifer, random: Random, level: number) {
  const { surface, limb, geometry } = build()
  const dark = new T.Color(spec.dark), light = new T.Color(spec.light), bark = new T.Color(0x5a4030)
  const { height, crown, droop } = spec
  const near = level === 0
  const tiers = level > 1 ? Math.min(4, spec.tiers) : spec.tiers
  // Every level draws the same random numbers, so a tree keeps its shape as you approach.
  const plan = Array.from({ length: 10 }, () => ({
    turn: random() * tau, reach: 1 + spec.ragged * (random() * 2 - 1), shift: [random() - .5, random() - .5],
    lobes: Array.from({ length: spec.lobes }, () => ({ length: 1 - spec.ragged * random(), sag: random(), load: random() })),
  }))
  const twist = between(random, -1, 1) * .5
  const trunk = (y: number) => twist * Math.sin(y / height * 3)
  surface(near ? 9 : 4, level ? 5 : 11, (v, u) => {
    const y = lerp(-1.8, height * .72, v), a = -u * tau
    const flare = Math.exp(-Math.max(0, y) * 1.6) * .06
    const r = lerp(.94, .3, Math.max(0, y) / height / .72) + flare + (near ? .05 * Math.sin(a * 5 + y * .7) : 0)
    return [trunk(y) + r * Math.cos(a), y, r * Math.sin(a), mix(bark, dark, .25 + .3 * Math.sin(a * 5 + y))]
  })
  const gap = (height - spec.clear) / tiers
  for (let t = 0; t < tiers; t++) {
    const { turn, reach, shift, lobes } = plan[t]!
    const u0 = t / tiers
    const base = spec.clear + gap * (t + .45)
    const radius = Math.max(.5, crown * (1 - u0) ** spec.taper * (level > 1 ? .94 : reach))
    const rise = gap * (t === tiers - 1 ? .72 : 1.12)
    const sag = radius * droop
    const cx = trunk(base) + shift[0]! * radius * spec.ragged, cz = shift[1]! * radius * spec.ragged
    const cols = near ? spec.lobes * 5 : level === 1 ? spec.lobes * 2 : level === 2 ? 7 : 5
    // Lobes are boughs. Between them the skirt draws in and lifts.
    const bough = (u: number) => {
      const at = u * spec.lobes, i = Math.floor(at + .5) % spec.lobes
      const peak = level > 1 ? .8 : Math.abs(Math.cos((at - Math.floor(at + .5)) * Math.PI)) ** .8
      const lobe = lobes[i]!
      return { peak, lobe, reach: (1 - spec.notch * (1 - peak)) * (level > 1 ? 1 : lerp(1, lobe.length, peak)) }
    }
    const profile = level > 1 ? [[.03, 0], [1, 1], [.15, .55]] : [[.03, 0], [.42, .3], [.8, .72], [1, 1.02], [.72, .86], [.15, .5]]
    const last = profile.length - 1
    function skirt(v: number, u: number, load: (at: ReturnType<typeof bough>) => number, lift: number) {
      const a = turn + u * tau, at = bough(u)
      const edge = load(at)
      const x = v * edge
      // Walk the bough's curve from trunk to tip.
      const r = radius * lerp(x, x * at.reach, x)
      const fall = x * x * .7 + x * .3
      const y = base + rise * (1 - x) ** 1.35 - sag * fall * lerp(.55, 1 + .35 * at.lobe.sag, at.peak) + lift * (1 - v ** 4) - .04 * v
      return [cx + r * Math.cos(a), y, cz + r * Math.sin(a)] as const
    }
    surface(profile.length, cols, (v, u) => {
      const j = Math.round(v * last), [r, d] = profile[j]!
      const under = j > (level > 1 ? 1 : 3)
      const at = bough(u)
      const [x, y, z] = skirt(r!, u, () => 1, 0)
      const drop = under ? (level > 1 ? .12 : .1) * radius + .06 * d! : 0
      const tone = under ? mix(dark, bark, .15).multiplyScalar(.62) : mix(dark, light, r! * (.55 + .45 * at.peak))
      // Distant trees carry their snow in the vertex colours.
      if (level > 1 && !under) tone.lerp(snow, spec.snow * (j ? .18 : .95))
      return [x, y - drop, z, tone]
    })
    if (level > 1) continue
    // A separate, uneven blanket with its edge tucked into the needles.
    surface(near ? 5 : 3, cols, (v, u) => {
      const [x, y, z] = skirt(v, u, ({ lobe, peak }) =>
        Math.min(.96, (.22 + .8 * spec.snow * (.35 + .65 * lobe.load)) * lerp(.72, 1, peak)), radius * (.05 + .07 * spec.snow))
      return [x, y, z, mix(snow, shade, v ** 3 * .55)]
    })
  }
  const top = new T.Vector3(trunk(height), height + .25, 0)
  if (level < 2) limb(new T.Vector3(trunk(height * .9), height * .9, 0), top, .16, .03, 5, dark, 0)
  return geometry()
}

/** Leafless trees: a winding trunk, long forking branches and snow on the shallow ones. */
function bare(random: Random, level: number, young: boolean) {
  const { surface, limb, geometry } = build()
  const bark = new T.Color(young ? 0x94867a : 0x6b5648), twig = new T.Color(young ? 0x6b5a50 : 0x4c3c33)
  const height = young ? 14 : 19
  const sides = [10, 6, 4, 3][level]!, depth = level > 1 ? 1 : 2
  const path = new T.CatmullRomCurve3([-1.6, 1, .25 * height, .5 * height, .75 * height, height].map((y, i) =>
    new T.Vector3((random() - .5) * .42 * i * Math.min(1, i / 2), y, (random() - .5) * .42 * i * Math.min(1, i / 2))))
  const radius = (v: number) => lerp(1, .07, v ** .85)
  const p = new T.Vector3(), grain = noise(random, 1.2)
  surface([18, 8, 5, 4][level]!, sides, (v, u) => {
    const a = -u * tau
    path.getPoint(v, p)
    const c = mix(bark, twig, .35 + .6 * grain(Math.cos(a) * 2, p.y * 1.4, Math.sin(a) * 2))
    return [p.x + radius(v) * Math.cos(a), p.y, p.z + radius(v) * Math.sin(a), c]
  })
  const yAxis = new T.Vector3(0, 1, 0)
  function grow(random: Random, from: T.Vector3, direction: T.Vector3, length: number, r: number, left: number) {
    const to = from.clone().addScaledVector(direction, length)
    const bend = length * between(random, .04, .12) * (level > 1 ? 0 : 1)
    limb(from, to, r, r * .35, Math.max(3, sides - 4), left === depth ? bark : twig, 1, bend)
    for (let k = 0; k < 4 && left; k++) {
      const at = .3 + .2 * k + .1 * random(), side = k % 2 ? 1 : -1
      const fork = direction.clone().applyAxisAngle(yAxis, side * between(random, .5, .95))
      fork.y += between(random, .05, .4)
      const start = from.clone().lerp(to, at)
      start.y += bend * Math.sin(Math.PI * at) * .8
      grow(createRng(Math.floor(random() * 2 ** 32)), start, fork.normalize(),
        Math.max(.5, length * between(random, .36, .56) * (1.25 - at)), r * .5, left - 1)
    }
  }
  const boughs = young ? 9 : 13
  for (let i = 0; i < boughs; i++) {
    const v = lerp(.3, .93, (i + .6 * random()) / boughs), turn = i * 2.4 + random()
    path.getPoint(v, p)
    const reach = (young ? 4.4 : 5.2) * (1 - .72 * (v - .3) / .63) * between(random, .75, 1)
    const direction = new T.Vector3(Math.cos(turn), between(random, .3, .85), Math.sin(turn)).normalize()
    // Each bough has its own numbers, so every detail level keeps the same outline.
    grow(createRng(Math.floor(random() * 2 ** 32)), p.clone(), direction, reach, radius(v) * .5, depth)
  }
  return geometry()
}

const stone = [0x6f7a88, 0x7d7a76, 0x59667a, 0x8a857c, 0x666c70, 0x74808c]

/** Weathered boulders within a unit circle, top at `n.rock` radii and buried below the snow. */
function rock(random: Random, level: number, index: number) {
  const parts = index % 3 === 1 ? 3 : index % 3 === 2 ? 2 : 1
  const points: number[] = [], colors: number[] = [], indices: number[] = []
  const tone = new T.Color(stone[index % stone.length]!)
  const p = new T.Vector3()
  const turn = random() * tau
  for (let k = 0; k < parts; k++) {
    const rough = noise(random, 1.9), fine = noise(random, 5), drift = noise(random, 2.6)
    const planes = Array.from({ length: 14 }, () =>
      ({ d: new T.Vector3(random() - .5, (random() - .35) * .9, random() - .5).normalize(), at: between(random, .66, .88) }))
    const round = mergeVertices(new T.IcosahedronGeometry(1, k ? [7, 3, 1, 1][level]! : [13, 5, 2, 1][level]!).deleteAttribute('uv').deleteAttribute('normal'), 1e-4)
    const at = round.getAttribute('position')
    let widest = 0, top = 0
    for (let i = 0; i < at.count; i++) {
      p.fromBufferAttribute(at, i)
      p.y = Math.sign(p.y) * Math.abs(p.y) ** .72
      p.multiplyScalar(1 + .2 * rough(p.x, p.y, p.z))
      // Soft flats, as if worn by ice, without hard edges.
      for (const { d, at } of planes) {
        const over = p.dot(d) - at
        if (over > 0) p.addScaledVector(d, -over * over / (over + .045) * .88)
      }
      if (!level) p.multiplyScalar(1 + .03 * fine(p.x, p.y * 2, p.z))
      at.setXYZ(i, p.x, p.y, p.z)
      widest = Math.max(widest, Math.hypot(p.x, p.z))
      top = Math.max(top, p.y)
    }
    const size = parts === 1 ? 1 : k ? between(random, .42, .55) : .87
    const angle = turn + (k - 1) * between(random, 1.7, 2.4)
    const away = 1 - size - (k ? .02 : 0), cx = away * Math.cos(k ? angle : turn + Math.PI), cz = away * Math.sin(k ? angle : turn + Math.PI)
    const height = k ? size * between(random, .9, 1.35) : n.rock * (parts > 1 ? .92 : 1)
    for (let i = 0; i < at.count; i++)
      at.setXYZ(i, at.getX(i) / widest * size, (at.getY(i) / top * .72 + .28) * height, at.getZ(i) / widest * size)
    round.computeVertexNormals()
    const normals = round.getAttribute('normal')
    const offset = points.length / 3
    for (let i = 0; i < at.count; i++) {
      p.fromBufferAttribute(at, i)
      const low = p.y / height
      const facing = normals.getY(i) + .3 * drift(p.x, p.y, p.z) - .12 * (index % 3 - 1)
      const cap = smoothstep(facing, .5, .6) * smoothstep(low, .3, .42)
      const banked = smoothstep(normals.getY(i) * .3 + .32 - low, .16, .32)
      const tint = mix(tone, new T.Color(0x39434f), .3 + .8 * fine(p.x, p.y * 2.2, p.z) - .3 * low)
      points.push(p.x + cx, p.y + cap * .11 * height * .6, p.z + cz)
      const c = tint.lerp(snow, Math.max(cap, banked * .9))
      colors.push(c.r, c.g, c.b)
    }
    for (const i of round.index!.array) indices.push(i + offset)
    round.dispose()
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

const barks = [0x6a4a35, 0x5a463b, 0x77583d, 0x544a44]
const cut = new T.Color(0xd9ab6c), ring = new T.Color(0xb07f48)
const rings = (r: number, bark: Color) => r > .9 ? bark.clone() : mix(cut, ring, .5 + .5 * Math.sin(r * 34) - .25 * (1 - r))

/** One trunk radius wide, `n.stump` high, with roots below the snow. */
function stump(random: Random, level: number, index: number) {
  const { surface, limb, geometry } = build()
  const bark = new T.Color(barks[index % barks.length]!), deep = mix(bark, new T.Color(0x2b1c14), .65)
  const cols = [40, 18, 9, 9][level]!, wobble = noise(random, 1.5), grain = noise(random, 2)
  const roots = 4 + Math.floor(random() * 3), phase = random() * tau
  const lean = between(random, -.22, .22), torn = index % 2 ? between(random, .35, .6) : 0
  const top = (a: number, r: number) => n.stump + lean * r * Math.cos(a) + torn * smoothstep(r * Math.cos(a - phase), .45, 1)
  const edge = (a: number, y: number) => {
    const root = .5 + .5 * Math.cos(roots * a + phase)
    return .9 + .05 * wobble(2 * Math.cos(a), y, 2 * Math.sin(a)) + (level ? 0 : .025 * Math.sin(17 * a + 2 * grain(Math.cos(a), y * .5, Math.sin(a))))
      + .14 * root * Math.exp(-Math.max(0, y) * 2.4)
  }
  surface(level ? 4 : 9, cols, (v, u) => {
    const a = -u * tau, y = lerp(-1.3, top(a, .9), v), r = edge(a, y)
    const ridge = .5 + .5 * Math.sin(17 * a + 2 * grain(Math.cos(a), y * .5, Math.sin(a)))
    const c = mix(deep, bark, .35 + .65 * ridge).lerp(snow, smoothstep(.3 - y + .25 * wobble(3 * Math.cos(a), 0, 3 * Math.sin(a)), 0, .25))
    return [r * Math.cos(a), y, r * Math.sin(a), c]
  })
  surface(level ? 5 : 16, cols, (v, u) => {
    const a = -u * tau, r = 1 - v
    const w = r * edge(a, n.stump)
    return [w * Math.cos(a), top(a, r * .9) + .015 * wobble(5 * w * Math.cos(a), 0, 5 * w * Math.sin(a)), w * Math.sin(a), rings(r, bark)]
  })
  // A cushion of snow to one side, so some of the rings show.
  const cx = .2 * Math.cos(phase + 2), cz = .2 * Math.sin(phase + 2), depth = between(random, .16, .34)
  surface(level ? 4 : 7, cols, (v, u) => {
    const a = u * tau, r = v * (.6 + .14 * wobble(2 * Math.cos(a), 3, 2 * Math.sin(a)))
    const x = cx + r * Math.cos(a), z = cz + r * Math.sin(a)
    return [x, top(Math.atan2(z, x), Math.hypot(x, z)) + depth * Math.sqrt(Math.max(0, 1 - v * v)) - .03, z, mix(snow, shade, v ** 4 * .7)]
  })
  if (level < 2 && index !== 1) {
    const from = new T.Vector3(.7 * Math.cos(phase), n.stump * .62, .7 * Math.sin(phase))
    limb(from, from.clone().multiplyScalar(1.45).add(new T.Vector3(0, .28, 0)), .2, .13, 8, bark, 1)
  }
  return geometry()
}

/** Lies along y with +z up, `n.log` radii from the centre to each end of the solid axis. */
function log(random: Random, level: number, index: number) {
  const { surface, limb, geometry } = build()
  const bark = new T.Color(barks[(index + 1) % barks.length]!), deep = mix(bark, new T.Color(0x2b1c14), .65)
  const cols = [30, 14, 8, 8][level]!, rows = [26, 10, 5, 5][level]!
  const wobble = noise(random, .6), grain = noise(random, 1.1)
  const half = n.log + .78, taper = between(random, -.05, .05), curve = between(random, -.14, .14)
  const spine = (y: number) => curve * (1 - (y / half) ** 2)
  const width = (a: number, y: number) => .91 + taper * y / half + .05 * wobble(1.5 * Math.cos(a), y * .7, 1.5 * Math.sin(a)) +
    (level ? 0 : .025 * Math.sin(13 * a + 2 * grain(Math.cos(a), y * .5, Math.sin(a))))
  surface(rows, cols, (v, u) => {
    const a = -u * tau, y = lerp(-half, half, v), r = width(a, y)
    const ridge = .5 + .5 * Math.sin(13 * a + 2 * grain(Math.cos(a), y * .5, Math.sin(a)))
    return [spine(y) + r * Math.cos(a), y, r * Math.sin(a), mix(deep, bark, .3 + .7 * ridge)]
  })
  for (const side of [-1, 1]) {
    const slant = between(random, -.22, .22)
    surface(level ? 4 : 14, cols, (v, u) => {
      const a = -side * u * tau, r = (1 - v) * width(a, side * half)
      return [r * Math.cos(a), side * half + slant * r * Math.sin(a) * v, r * Math.sin(a), rings(1 - v, bark)]
    })
  }
  // Drifted patches along the top, tucked in at their edges.
  const patches = index % 2 ? [[-half * .97, -half * .12], [half * .1, half * .93]] : [[-half * .9, half * .72]]
  for (const [a, b] of patches) {
    surface(level ? 7 : 18, level ? 6 : 10, (v, u) => {
      const y = lerp(a!, b!, v), end = Math.sin(Math.PI * v) ** .35
      const reach = end * (.72 + .3 * wobble(1, y * 1.6, 4)), t = Math.PI / 2 + (.5 - u) * 2 * reach
      const lift = (.2 + .07 * wobble(3, y * 1.2, 0)) * end * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)) - .02
      const r = width(t, y) + lift
      return [spine(y) + r * Math.cos(t), y, r * Math.sin(t), mix(snow, shade, (2 * u - 1) ** 4 * .7)]
    }, false)
  }
  const stubs = level > 1 ? 0 : 2 + index % 3
  for (let i = 0; i < stubs; i++) {
    const y = lerp(-.75, .75, (i + random()) / stubs) * n.log, a = between(random, .1, .9) * Math.PI
    const out = new T.Vector3(Math.cos(a), between(random, -.5, .5), Math.sin(a)).normalize()
    const from = new T.Vector3(spine(y), y, 0).addScaledVector(out, .7)
    limb(from, from.clone().addScaledVector(out, between(random, .5, .95)), .19, .1, 7, bark, 0)
  }
  return geometry()
}

const variants: Record<Kind, number> = { tree: conifers.length + 2, rock: 6, stump: 4, log: 4 }
function shape(kind: Kind, index: number, seed: number, level: number) {
  const random = createRng(seed ^ Math.imul(index + 1, 0x9e3779b1) ^ kind.length * 7919)
  if (kind === 'rock' && index === -1) {
    const ice = new T.CylinderGeometry(.72, 1, 2.6, 8).translate(0, .6, 0)
    const colors = new T.Float32BufferAttribute(new Float32Array(ice.attributes.position!.count * 3), 3)
    for (let i = 0; i < colors.count; i++) {
      const top = ice.attributes.position!.getY(i) > 0
      colors.setXYZ(i, top ? .61 : .06, top ? .9 : .45, 1)
    }
    return ice.setAttribute('color', colors)
  }
  if (kind === 'rock') return rock(random, level, index)
  if (kind === 'stump') return stump(random, level, index)
  if (kind === 'log') return log(random, level, index)
  const spec = conifers[index]
  return spec ? conifer(spec, random, level) : bare(random, level, index > conifers.length)
}

/** Trunk radii from the snow to the tip, for scaling scenery by height. */
export function treeHeight(index: number) {
  return conifers[index]?.height ?? (index > conifers.length ? 14 : 19)
}

/** A tiered conifer for hills hundreds of metres away. */
export function distantTree(seed: number) {
  const geometry = conifer(conifers[1]!, createRng(seed), 3).scale(1 / 21, 1 / 21, 1 / 21)
  geometry.deleteAttribute('normal')
  return geometry
}

interface Plant { matrix: T.Matrix4, tint: T.Color, s: number, aside: number }

/** Instanced natural objects. Shapes follow the seed, and nearby ones never repeat. */
export function createNature(parent: T.Object3D, seed: number) {
  const random = createRng(seed ^ 0x3a7e)
  const material = new T.MeshLambertMaterial({ vertexColors: true })
  // The sun stands ahead of the skier. Light bounced off the snow fills in the near sides.
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 grainAt;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ngrainAt = position;')
    shader.fragmentShader = `
      varying vec3 grainAt;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float value(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f *= f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      // Fine grain on stone, bark and needles. It fades before it could shimmer, and on snow.
      float fine = 1.0 - smoothstep(0.03, 0.14, length(fwidth(grainAt)));
      if (fine > 0.0) {
        float grain = value(grainAt * 7.0) * 0.6 + value(grainAt * 19.0) * 0.4 - 0.5;
        diffuseColor.rgb *= 1.0 + ${n.grain} * grain * fine * (1.0 - smoothstep(0.35, 0.8, diffuseColor.b));
      }
    `).replace('#include <opaque_fragment>', `outgoingLight += diffuseColor.rgb * ${n.bounce};\n#include <opaque_fragment>`)
  }
  const groups = new Map<string, { kind: Kind, index: number, plants: Plant[] }>()
  const recent = new Map<Kind, number[]>()

  /** Pick a variant other than the last few. Bare trees stay rare. Call in course order. */
  function choose(kind: Kind) {
    const last = recent.get(kind) ?? []
    recent.set(kind, last)
    let index: number
    do index = Math.floor(random() * variants[kind])
    while (last.includes(index) || kind === 'tree' && index >= conifers.length && random() < .6)
    last.push(index)
    if (last.length > Math.min(3, variants[kind] - 1)) last.shift()
    return index
  }
  function add(kind: Kind, index: number, matrix: T.Matrix4, aside: number) {
    const key = kind + index
    let group = groups.get(key)
    if (!group) groups.set(key, group = { kind, index, plants: [] })
    const bright = between(random, .86, 1.04), warm = between(random, -.03, .03)
    group.plants.push({ matrix, aside, s: -matrix.elements[14],
      tint: new T.Color(bright * (1 + warm), bright, bright * (1 - warm)) })
  }

  let sets: { plants: Plant[], levels: T.InstancedMesh[] }[] = []
  function finish() {
    sets = [...groups.values()].map(({ kind, index, plants }) => {
      plants.sort((a, b) => a.s - b.s)
      const levels = n.levels.map((_, level) => {
        const mesh = new T.InstancedMesh(shape(kind, index, seed, level), material, plants.length)
        mesh.name = kind
        mesh.userData = { index, level }
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
        mesh.setColorAt(0, plants[0]!.tint)
        mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
        // Instances move between levels, so the scene culls them by distance instead.
        mesh.frustumCulled = false
        parent.add(mesh)
        return mesh
      })
      return { plants, levels }
    })
    move(0)
  }

  let last = -Infinity
  /** Sort everything in range into detail levels, every few metres. */
  function move(s: number) {
    if (Math.abs(s - last) < n.refresh) return
    last = s
    for (const { plants, levels } of sets) {
      for (const mesh of levels) mesh.count = 0
      for (const { matrix, tint, s: at, aside } of plants) {
        if (at < s - n.behind) continue
        if (at > s + n.levels.at(-1)!) break
        const distance = Math.hypot(at - s, aside)
        const mesh = levels[n.levels.findIndex(far => distance < far)] ?? levels.at(-1)!
        mesh.setMatrixAt(mesh.count, matrix)
        mesh.setColorAt(mesh.count++, tint)
      }
      for (const mesh of levels) {
        mesh.visible = mesh.count > 0
        for (const [data, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3]] as const) {
          data.clearUpdateRanges()
          data.addUpdateRange(0, mesh.count * size)
          data.needsUpdate = mesh.count > 0
        }
      }
    }
  }
  return { choose, add, finish, move, random }
}
