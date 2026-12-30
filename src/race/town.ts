import * as T from 'three'
import { distantTree } from './nature'
import { EFFECTS, TERRAIN, TOWN as t } from './config'
import { createRng } from './rng'
import type { Course } from './types'

type Paint = T.MeshBasicMaterial | T.MeshLambertMaterial

// Each ramp adds its share of the haze over a distance interval in metres.
export const hazeRamps = {
  town: [[t.clear, t.clear + 2 * (t.mist - t.clear), t.limit]],
  valley: [[550, 3900, .45], [3500, 5300, .55]],
} as const

export function mist(material: Paint, haze: T.Color, landscape = false) {
  material.fog = false
  material.customProgramCacheKey = () => landscape ? 'valley' : 'town'
  material.onBeforeCompile = shader => {
    shader.uniforms.haze = { value: haze }
    shader.vertexShader = 'varying vec3 eye;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\neye = mvPosition.xyz;')
    const fade = hazeRamps[landscape ? 'valley' : 'town'].map(([start, end, weight]) => {
      const ramp = landscape ? `smoothstep(${start}., ${end}., length(eye))`
        : `clamp((length(eye) - ${start}.) / ${end - start}., 0., 1.)`
      return `${weight} * ${ramp}`
    }).join(' + ')
    shader.fragmentShader = 'uniform vec3 haze; varying vec3 eye;\n' + shader.fragmentShader
      .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, haze, ${fade});
        #include <opaque_fragment>`)
  }
  return material
}

const snow = 0xf5faff, wood = 0x844932, steel = 0x37465b
const bright = [0xef4444, 0x1487cb, 0xffb821, 0x15ab93, 0xb24c97]

function builder(parent: T.Object3D, haze: T.Color, seed: number) {
  const box = new T.BoxGeometry()
  const ball = new T.SphereGeometry(.5, 6, 4)
  const gable = new T.BoxGeometry()
  const points = gable.attributes.position!
  for (let i = 0; i < points.count; i++) if (points.getY(i) > 0) points.setX(i, 0)
  gable.computeVertexNormals()
  const shapes = {
    gable,
    house: box, trim: box, street: box, lamp: box, lift: box, arch: box, fence: box,
    window: new T.PlaneGeometry(), smoke: ball, crowd: ball,
    pine: distantTree(seed), tent: new T.CylinderGeometry(.5, .5, 1, 12), cap: new T.ConeGeometry(.5, 1, 12),
    roof: new T.BoxGeometry(1, 1, 1, 2, 2, 1),
  }
  // Soften the snow slab's outer edges.
  const p = shapes.roof.attributes.position!
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i)) p.setY(i, p.getY(i) * (p.getX(i) ? .58 : 1))
    else p.setX(i, p.getX(i) * 1.05)
  }
  shapes.roof.computeVertexNormals()
  type Shape = keyof typeof shapes
  const batches = new Map<Shape, { matrix: T.Matrix4, tint: T.Color }[]>()
  function put(shape: Shape, tint: number, x: number, y: number, s: number, w: number, h: number, d: number, pose?: T.Matrix4) {
    const matrix = new T.Matrix4().makeScale(w, h, d).setPosition(x, y, -s)
    if (pose) matrix.premultiply(pose)
    if (!batches.has(shape)) batches.set(shape, [])
    batches.get(shape)!.push({ matrix, tint: new T.Color(tint) })
    return matrix
  }
  function finish() {
    const lit = mist(new T.MeshLambertMaterial(), haze)
    const packed = mist(new T.MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), haze)
    const glow = mist(new T.MeshBasicMaterial(), haze)
    for (const [shape, items] of batches) {
      const material = shape === 'smoke'
        ? mist(new T.MeshBasicMaterial({ transparent: true, opacity: .26, depthWrite: false }), haze)
        : shape === 'pine' ? mist(new T.MeshBasicMaterial({ vertexColors: true }), haze)
        : shape === 'street' ? packed
        : shape === 'window' || shape === 'lamp' ? glow : lit
      const mesh = new T.InstancedMesh(shapes[shape], material, items.length)
      mesh.name = 'town-' + shape
      items.forEach(({ matrix, tint }, i) => {
        mesh.setMatrixAt(i, matrix)
        mesh.setColorAt(i, tint)
      })
      parent.add(mesh)
    }
  }
  return { put, finish }
}

type Put = ReturnType<typeof builder>['put']

function beam(put: Put, shape: 'lift' | 'fence', color: number,
  a: T.Vector3, b: T.Vector3, w: number, h: number) {
  const mid = a.clone().lerp(b, .5)
  put(shape, color, mid.x, mid.y, -mid.z, w, h, a.distanceTo(b))
    .lookAt(a, b, new T.Vector3(0, 1, 0)).scale(new T.Vector3(w, h, a.distanceTo(b) + .08))
}

type Lot = { x: number, s: number, w: number, d: number, yaw: number }

// Project both rectangles onto each pair of local axes in (x, downhill).
function overlaps(a: Lot, b: Lot) {
  const c = Math.abs(Math.cos(a.yaw - b.yaw)), s = Math.abs(Math.sin(a.yaw - b.yaw))
  function separated(p: Lot, q: Lot) {
    const dx = q.x - p.x, ds = q.s - p.s
    const u = Math.cos(p.yaw), v = Math.sin(p.yaw)
    return 2 * Math.abs(dx * u + ds * v) > p.w + c * q.w + s * q.d ||
      2 * Math.abs(ds * u - dx * v) > p.d + s * q.w + c * q.d
  }
  return !separated(a, b) && !separated(b, a)
}

function frame(put: Put, x: number, y: number, s: number, yaw: number): Put {
  const pose = new T.Matrix4().makeRotationY(yaw).setPosition(x, y, -s)
  return (shape, color, u, v, z, w, h, d, child) =>
    put(shape, color, u, v, z, w, h, d, child ? pose.clone().multiply(child) : pose)
}

function roof(put: Put, w: number, h: number, d: number, pitch: number) {
  const rise = w * pitch / 2
  put('gable', wood, 0, h + rise / 2, 0, w, rise, d)
  for (const side of [-1, 1]) {
    const length = Math.hypot(w / 2, rise) + 2
    put('roof', snow, side * w / 4, h + rise / 2, 0, 1, 1, 1)
      .multiply(new T.Matrix4().makeRotationZ(-side * Math.atan(pitch)))
      .scale(new T.Vector3(length, 1.15, d + 3))
  }
  return h + rise
}

function village(put: Put, cx: number, end: number, floor: number, random: () => number) {
  const pick = (colors: number[]) => colors[Math.floor(random() * colors.length)]!
  const occupied: Lot[] = []
  const homes: Lot[] = []
  const local = frame(put, cx, floor, end, 0)
  function pave(x: number, s: number, w: number, d: number, yaw = 0) {
    occupied.push({ x, s, w, d, yaw })
    frame(local, x, 0, s, yaw)('street', 0xb5cadb, 0, .025, 0, w, .04, d)
  }
  pave(0, 290, 52, 44)
  const street = (...points: [number, number][]) =>
    new T.CatmullRomCurve3(points.map(([x, s]) => new T.Vector3(x, 0, s)))
  const streets = [
    street([0, 92], [18, 160], [-12, 230], [0, 290], [39, 367], [18, 458], [-53, 596]),
    street([18, 160], [-63, 143], [-147, 167], [-221, 239]),
    street([-12, 230], [66, 210], [125, 152], [191, 134]),
    street([0, 290], [-78, 261], [-152, 272], [-235, 332], [-258, 391]),
    street([0, 290], [71, 313], [153, 282], [224, 212]),
    street([39, 367], [-42, 409], [-107, 406], [-171, 464]),
  ]
  for (const road of streets) {
    const points = road.getSpacedPoints(Math.ceil(road.getLength() / 8))
    points.slice(1).forEach((b, i) => {
      const a = points[i]!
      pave((a.x + b.x) / 2, (a.z + b.z) / 2, a.distanceTo(b) + 1.6, t.road, Math.atan2(b.z - a.z, b.x - a.x))
    })
  }
  function reserve(lot: Lot) {
    const padded = { ...lot, w: lot.w + 3.6, d: lot.d + 3.6 }
    const radius = Math.hypot(padded.w, padded.d) / 2
    if (lot.s - radius <= EFFECTS.valley.toe ||
      lot.s + radius >= EFFECTS.valley.lakeDistance - 1.35 * EFFECTS.valley.lakeDepth ||
      occupied.some(other => overlaps(other, padded))) return false
    occupied.push(padded)
    return true
  }
  const church = { x: -15, s: 327, w: 16, d: 21, yaw: -.1 }
  reserve(church)
  const chapel = frame(local, church.x, 0, church.s, church.yaw)
  chapel('house', 0xffefd5, 0, 6, 0, 16, 12, 21)
  roof(chapel, 16, 12, 21, .86)
  chapel('trim', 0xffe7c9, 0, 12, -6, 8, 24, 8)
  chapel('cap', snow, 0, 34, -6, 12, 21, 12)
  chapel('window', 0xffc751, 0, 20, -10.1, 2, 4, 1)

  function chalet(lot: Lot, hotel = false) {
    if (!reserve(lot)) return
    homes.push(lot)
    const { x, s, w, d, yaw } = lot
    const place = frame(local, x, 0, s, yaw)
    const h = hotel ? 13 + random() * 3 : 5 + random() * 4
    place('house', pick([wood, 0x653832, 0xa35935]), 0, 1.6, 0, w, 3.2, d)
    place('trim', pick([0xffecd2, 0xd79b65, 0xfffaf0, 0xb76d45]), 0, h / 2 + 1.6, 0, w, h - 3.2, d)
    const top = roof(place, w, h, d, .41 + random() * .39)
    for (const turn of [0, Math.PI, ...(Math.abs(Math.cos(yaw)) < .55 ? [Math.sign(yaw) * -Math.PI / 2] : [])]) {
      const front = frame(place, 0, 0, 0, turn)
      const [width, depth] = Math.abs(turn) === Math.PI / 2 ? [d, w] : [w, d]
      for (let y = 1.8; y < h - .7; y += 3)
        for (let u = 2; u < width - 1; u += 3.4)
          front('window', random() < .62 ? 0xffda73 : steel, u - width / 2, y, -depth / 2 - .04, 1.45, 1.6, 1)
    }
    const chimney = top - h + 2
    place('trim', 0x933f32, w / 4, h + chimney / 2, 0, 1.4, chimney, 1.4)
    if (random() < .13) for (let i = 0; i < 5; i++)
      place('smoke', snow, w / 4 + i * .9, top + 2.6 + i * 1.5, 0, 2 + i, 3 + i, 2 + i)
  }
  for (const [x, s, yaw] of [[19, 252, -.26], [-48, 307, 1.2], [54, 273, -1.3], [-56, 233, .35]] as const)
    chalet({ x, s, yaw, w: 23, d: 17 }, true)

  const candidates: Lot[] = []
  for (const road of streets) for (const side of [-1, 1]) {
    const length = road.getLength()
    for (let at = 9 + random() * 14; at < length;) {
      const p = road.getPointAt(at / length), tangent = road.getTangentAt(at / length)
      const edge = T.MathUtils.smoothstep(Math.hypot(p.x, p.z - 290), 65, 245)
      const w = 9 + random() * 7, d = 8 + random() * 6
      const offset = side * (d / 2 + 7 + random() * (5 + edge * 10))
      const yaw = Math.atan2(tangent.z, tangent.x) + (random() - .5) * .19
      candidates.push({ x: p.x - tangent.z * offset, s: p.z + tangent.x * offset, w, d, yaw })
      at += w + 7 + random() * (7 + edge * 32)
    }
  }
  // Fill from the centre out, leaving a broken fringe at the last bends.
  candidates.sort((a, b) => Math.hypot(a.x, a.s - 290) - Math.hypot(b.x, b.s - 290))
  for (const lot of candidates) {
    if (homes.length >= 99) break
    chalet(lot)
  }
  let trees = 0
  for (const lot of homes) {
    const angle = random() * Math.PI * 2
    const radius = 14 + random() * 21
    for (let i = 0; i < 5 && trees < 200; i++) {
      const x = lot.x + Math.cos(angle) * radius + random() * 14 - 7
      const s = lot.s + Math.sin(angle) * radius + random() * 14 - 7
      if (!reserve({ x, s, w: 2, d: 2, yaw: 0 })) continue
      const h = 6 + random() * 9
      frame(local, x, 0, s, random() * 6.28)('pine', snow, 0, 0, 0, h, h, h)
      trees++
    }
  }
  for (const x of [-23, 23]) for (const s of [271, 309]) {
    local('trim', steel, x, 2, s, .24, 4, .24)
    local('lamp', 0xffd875, x, 4, s, .8, 1, .8)
  }
}

function chairlift(put: Put, course: Course) {
  const offset = course.halfWidth + TERRAIN.forestGap + TERRAIN.forestDepth + 10
  const bottom = course.length + 28
  const spans = Math.ceil(bottom / t.liftSpacing)
  let last: T.Vector3 | undefined
  for (let i = 0; i <= spans; i++) {
    const s = bottom * i / spans, x = course.center(s) - offset
    const y = course.height(s, x), top = y + t.cableHeight
    put('lift', steel, x, (y + top) / 2, s, .8, t.cableHeight, .8)
    put('lift', steel, x, top, s, 6, .55, .7)
    const here = new T.Vector3(x, top, -s)
    if (last) for (const side of [-2.4, 2.4]) {
      const shift = new T.Vector3(side, 0, 0)
      beam(put, 'lift', steel, last.clone().add(shift), here.clone().add(shift), .14, .14)
      const seat = last.clone().lerp(here, .5).add(shift)
      put('lift', steel, seat.x, seat.y - 1.7, -seat.z, .16, 3.4, .16)
      put('lift', 0xce4835, seat.x, seat.y - 3.4, -seat.z, 2.6, .25, 1)
      put('lift', steel, seat.x, seat.y - 3, -seat.z + Math.sign(side) * .45, 2.6, .85, .16)
    }
    if (i === spans) {
      const station = frame(put, x, y, s, 0)
      station('lift', wood, 0, 3, 0, 8, 6, 9)
      roof(station, 8, 6, 9, .52)
      for (const u of [-2.4, 0, 2.4]) station('window', 0xffda73, u, 3.8, -4.55, 1.8, 2, 1)
    }
    last = here
  }
}

const ARCH = 34 // metres past the start line

function festival(put: Put, course: Course, occasion: boolean, random: () => number) {
  const end = course.length, width = course.halfWidth
  for (const side of [-1, 1]) {
    function spot(s: number, gap: number) {
      const x = course.center(s) + side * (width + gap)
      return new T.Vector3(x, course.height(s, x), -s)
    }
    let last = spot(end, 2)
    for (let i = 0; i <= 10; i++) {
      const p = spot(end + i * 4, 2)
      put('fence', steel, p.x, p.y + .65, -p.z, .15, 1.3, .15)
      p.y += .8
      if (i) beam(put, 'fence', 0xef523c, last, p, .12, .72)
      last = p
    }
    for (const s of [end + 9, end + 28]) {
      const p = spot(s, 12)
      put('tent', snow, p.x, p.y + 1.4, s, 6.4, 2.8, 6.4)
      put('cap', side > 0 ? bright[0]! : bright[1]!, p.x, p.y + 3.9, s, 7.2, 2.4, 7.2)
    }
    for (const base of occasion ? [0, end] : [end]) {
      for (let i = 0; i < (occasion ? 10 : 4); i++) {
        const s = base + 2 + i * (occasion ? 4 : 10)
        const p = spot(s, 2.5)
        put('trim', steel, p.x, p.y + 3, s, .14, 6, .14)
        put('trim', bright[i % bright.length]!, p.x + side, p.y + 5.3, s, 2, 1.4, .1)
      }
    }
    if (!occasion) continue
    // The start arch stands far enough down the course to frame the view.
    const post = spot(ARCH, 1)
    put('arch', steel, post.x, post.y + 7, ARCH, .8, 14, .8)
    for (let i = 0; i < 80; i++) {
      const s = end + 1 + i % 40 + random() * .25
      const p = spot(s, 4 + Math.floor(i / 40) * 1.3)
      const h = 1.2 + random() * .4
      put('crowd', bright[Math.floor(random() * bright.length)]!, p.x, p.y + h / 2, s, .8, h, .75)
      put('crowd', random() < .5 ? steel : snow, p.x, p.y + h + .12, s, .56, .56, .56)
    }
  }
  if (occasion) {
    const x = course.center(ARCH), y = course.height(ARCH, x)
    put('arch', 0x1663ae, x, y + 13.4, ARCH, width * 2 + 3, 1.3, .8)
    put('arch', snow, x, y + 14.2, ARCH, width * 2 + 4, .35, 1.2)
  }
}

export function createTown(parent: T.Object3D, course: Course, floor: number, seed: number, haze: T.Color, occasion: boolean) {
  const random = createRng(seed)
  const { put, finish } = builder(parent, haze, seed)
  village(put, course.center(course.length), course.length, floor, random)
  chairlift(put, course)
  festival(put, course, occasion, random)
  finish()
}
