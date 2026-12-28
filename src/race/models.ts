import * as T from 'three'
import type { RaceTextures } from './art'
import { createRng } from './rng'
import type { Course } from './types'

// Replace the primitives here with local model parts or textured meshes.
// Keep the ski contact point at the origin, facing -Z, and preserve the
// body pivot. The scene owns geometry and materials, and borrows race maps.
const navy = 0x142846
const snow = 0xf5fcff
const gold = 0xffbe18
const suits = [0xf0201a, 0x0958d4, 0x388646, 0xf2b90c, 0x7135be, 0x07889c, 0x80542e, 0xce318e]

export function skier(id: number) {
  const root = new T.Group()
  const body = new T.Group()
  root.add(body)
  body.position.y = .78
  const materials: T.MeshStandardMaterial[] = []
  const suit = suits[id]!
  const playerNavy = 0x1f2f5e
  const kit = id === 0
    ? { ski: suit, accent: suit, boot: snow, shin: playerNavy, trim: playerNavy, helmet: playerNavy, band: suit }
    : { ski: navy, accent: snow, boot: navy, shin: suit, trim: navy, helmet: suit, band: navy }
  function part(parent: T.Group, color: number, x: number, y: number, z: number,
    w: number, h: number, d: number, round = false) {
    const mesh = new T.Mesh(round ? new T.IcosahedronGeometry(.55, 1) : new T.BoxGeometry(),
      new T.MeshStandardMaterial({ color, flatShading: true, fog: false }))
    materials.push(mesh.material)
    mesh.scale.set(w, h, d)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  for (const side of [-1, 1]) {
    const x = side * .19
    part(root, kit.ski, x, .04, 0, .13, .06, 1.97)
    part(root, suit, x, .08, -.96, .13, .06, .26).rotation.x = .35
    part(root, kit.accent, x, .08, .75, .13, .03, .45)
    part(root, kit.boot, x, .18, 0, .18, .24, .36)
    part(root, kit.shin, x, .39, -.08, .19, .42, .21).rotation.x = -.42
    part(root, kit.trim, x * .8, .68, -.04, .22, .44, .24).rotation.x = .55
    part(body, suit, side * .33, .35, -.03, .17, .51, .19).rotation.z = side * .32
    part(body, kit.trim, side * .42, .12, -.1, .17, .2, .22, true)
    part(body, navy, side * .42, -.2, .49, .035, 1.45, .035).rotation.x = -1.05
    part(body, suit, side * .42, -.5, 1, .14, .04, .14).rotation.x = -1.05
  }
  part(body, suit, 0, .31, 0, .53, .7, .39)
  part(body, snow, 0, .46, 0, .55, .115, .4)
  part(body, navy, 0, .7, 0, .34, .18, .34)
  part(body, kit.helmet, 0, .92, -.07, .45, .47, .49, true)
  part(body, kit.band, 0, .91, -.1, .46, .105, .5)
  part(body, 0x3ee1ff, 0, .91, -.32, .38, .13, .1)
  const shadow = new T.Mesh(new T.CircleGeometry(1, 16),
    new T.MeshBasicMaterial({ color: navy, fog: false, transparent: true, opacity: .22, depthWrite: false }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(.12, .015, .12)
  shadow.scale.set(.58, 1.13, 1)
  root.add(shadow)
  let fading = false
  function setOverlap(overlap: boolean) {
    if (overlap === fading) return
    fading = overlap
    for (let i = 0; i < materials.length; i++) {
      const material = materials[i]!
      material.transparent = overlap
      material.opacity = overlap ? .32 : 1
      material.depthWrite = !overlap
      material.needsUpdate = true
    }
    shadow.material.opacity = overlap ? .07 : .22
  }
  return { root, body, setOverlap }
}

// GUESS Light, high-visibility haze and sunlight for each painted sky.
const palettes = {
  beginner: { fog: 0xd8efff, sun: 0xffefd8 },
  intermediate: { fog: 0xe2eff9, sun: 0xfff3df },
  advanced: { fog: 0xf5dfeb, sun: 0xffd6ac },
  expert: { fog: 0xd3e2ef, sun: 0xe8f2ff },
  master: { fog: 0xc6dcf6, sun: 0xd7e4ff },
}

function skyline(map: T.Texture) {
  // Camera-relative, 200 m forward. Repeat across the view, extending
  // the top row of sky above the image with clamp-to-edge wrapping.
  const width = 800
  const height = 64
  const repeats = width / (height * 2048 / 683)
  const geometry = new T.PlaneGeometry(width, height * 2)
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, .5 + (uv.getX(i) - .5) * repeats, uv.getY(i) * 2)
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ map, fog: false, depthWrite: false }))
  // Overlap the distant snow slightly. Fog colour fills below the treeline
  // where the finite piste ends, particularly at the sides of wide views.
  mesh.position.set(0, height - 5, -200)
  mesh.renderOrder = -1
  return mesh
}

function piste(course: Course, map: T.Texture | null) {
  const edge = course.halfWidth
  const bands = [-110, -edge, ...Array.from({ length: 39 }, (_, i) => edge * ((i + 1) / 20 - 1)), edge, 110]
  const points: number[] = []
  const uv: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const tints = map
    ? { edge: 0xeff6fc, light: 0xffffff, dark: 0xf9fcff }
    : { edge: 0xc2ddf2, light: 0xeaf5ff, dark: 0xe4eff9 }
  for (let j = 1; j < bands.length; j++) {
    const tint = new T.Color(j === 1 || j === bands.length - 1 ? tints.edge : j % 2 ? tints.dark : tints.light)
    for (let s = -32; s <= course.length + 240; s += 4) {
      const k = points.length / 3
      for (const x of [bands[j - 1]!, bands[j]!]) {
        points.push(course.center(s) + x, 0, -s)
        uv.push((course.center(s) + x) / 14, s / 14)
        colors.push(tint.r, tint.g, tint.b)
      }
      if (s > -32) indices.push(k - 2, k - 1, k, k, k - 1, k + 1)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  return new T.Mesh(geometry, new T.MeshBasicMaterial({ vertexColors: true, map }))
}

export function landscape(scene: T.Scene, course: Course, textures?: RaceTextures) {
  const random = createRng(course.length)
  const palette = palettes[textures?.backdrop ? course.skierClass : 'beginner']
  scene.background = new T.Color(textures?.backdrop ? palette.fog : 0x89cef7)
  scene.fog = new T.Fog(palette.fog, 44, 180)
  const sun = new T.DirectionalLight(palette.sun, 2.1)
  sun.position.set(-35, 60, 20)
  scene.add(sun, new T.HemisphereLight(0xffffff, 0x9fbada, 1.85))
  const slope = new T.Group()
  slope.rotation.x = -T.MathUtils.degToRad(course.slope)
  scene.add(slope)
  slope.add(piste(course, textures?.snow ?? null))

  const shapes = {
    pine: new T.PlaneGeometry(), rock: new T.PlaneGeometry(), ice: new T.BoxGeometry(),
    box: new T.BoxGeometry(), cone: new T.ConeGeometry(1, 1, 7),
    stone: new T.DodecahedronGeometry(1), peak: new T.ConeGeometry(1, 1, 5),
  }
  const horizon = new T.Group()
  slope.add(horizon)
  type Shape = keyof typeof shapes
  const batches = new Map<Shape, { matrix: T.Matrix4, color: T.Color }[]>()
  function stamp(shape: Shape, color: number, x: number, y: number, s: number, w: number, h: number, d: number) {
    let batch = batches.get(shape)
    if (!batch) {
      batch = []
      batches.set(shape, batch)
    }
    const matrix = new T.Matrix4().makeScale(w, h, d).setPosition(x, y, -s)
    batch.push({ matrix, color: new T.Color(color) })
    return matrix
  }
  if (textures?.backdrop) horizon.add(skyline(textures.backdrop))
  for (let i = -9; i <= 9; i++) {
    const height = 27 + random() * 23
    const distance = 192 + random() * 25
    // Keep tree and streak randomness identical with either skyline.
    if (textures?.backdrop) continue
    stamp('peak', 0x96b7d9, i * 24, height / 2 - 12, distance, 54, height, 34)
    stamp('peak', snow, i * 24, height * .85 - 12, distance, 16.5, height * .3, 10.5)
  }
  // Trees grow vertically, making the pitch of the run visible.
  const upright = new T.Matrix4().makeRotationX(-slope.rotation.x)
  function picture(kind: 'pine' | 'rock', x: number, s: number, r: number) {
    const pixels = kind === 'pine' ? 768 : 512
    // Pine foliage spans about 3/4 of its canvas. Rocks fill nearly all of it.
    const width = 2 * r / (kind === 'pine' ? .75 : .95)
    const height = width * pixels / 512
    upright.setPosition(x, 0, -s)
    stamp(kind, 0xffffff, 0, height * (.5 - 12 / pixels), 0, width, height, 1).premultiply(upright)
  }
  function pine(x: number, s: number, r: number) {
    if (textures?.pine) return picture('pine', x, s, r)
    upright.setPosition(x, 0, -s)
    stamp('box', 0x59433e, 0, r, 0, .4 * r, 2 * r, .4 * r).premultiply(upright)
    stamp('cone', 0x155061, 0, 2 * r, 0, r, 2.6 * r, r).premultiply(upright)
    stamp('cone', 0x26736d, 0, 3 * r, 0, .8 * r, 2.4 * r, .8 * r).premultiply(upright)
    stamp('cone', snow, 0, 3.5 * r, 0, .62 * r, 1.85 * r, .62 * r).premultiply(upright)
  }
  for (const side of [-1, 1]) {
    for (let s = -16; s < course.length + 150; s += 4) {
      const x = course.center(s) + side * course.halfWidth
      pine(x + side * (3 + random() * 14), s, 1 + random() * 2)
      if (s % 12 === 0) {
        stamp('box', navy, x, .58, s, .11, 1.16, .11)
        stamp('box', 0xff5626, x, 1.15, s, .19, .42, .19)
      }
    }
  }
  for (const o of course.obstacles) {
    if (o.kind === 'tree') pine(o.x, o.s, o.radius)
    else if (textures?.rock) picture('rock', o.x, o.s, o.radius)
    else stamp('stone', 0x566788, o.x, .28, o.s, o.radius, o.radius, o.radius)
  }
  for (const p of course.ice) {
    if (textures?.ice) {
      stamp('box', 0x217ebc, p.x, .002, p.s, p.width, .008, p.length)
      stamp('ice', 0x80daff, p.x, .005, p.s, p.width - .32, .008, p.length - .32)
    } else stamp('box', 0x60d4ff, p.x, .003, p.s, p.width, .008, p.length)
    for (let i = 0; i < 12; i++)
      stamp('box', 0xb5faff, p.x + random() * 8 - 4, .01, p.s + random() * 14 - 7, .12, .01, 3)
  }
  course.gates.forEach(({ x, s, width }, i) => {
    const color = i % 2 ? 0x0757ed : 0xed180e
    for (const side of [-1, 1]) {
      const pole = x + side * width / 2
      stamp('box', color, pole, 1.5, s, .15, 3, .15)
      stamp('box', color, pole + side * .6, 2.42, s, 1.2, 1, .12)
      stamp('box', snow, pole + side * .6, 2.23, s, 1.21, .16, .13)
    }
  })
  const highlight = new T.Group()
  slope.add(highlight)
  for (const side of [-1, 1]) {
    const arrow = new T.Mesh(new T.ConeGeometry(.65, 1.3, 4), new T.MeshBasicMaterial({ color: gold }))
    arrow.rotation.z = Math.PI
    arrow.position.set(side * course.gates[0]!.width / 2, 4.1, 0)
    highlight.add(arrow)
  }
  const line = new T.Mesh(new T.BoxGeometry(course.gates[0]!.width, .04, .45), new T.MeshBasicMaterial({ color: gold }))
  highlight.add(line)
  stamp('box', navy, course.center(0), .005, 0, course.halfWidth * 2, .01, .42)
  const finish = course.center(course.length)
  for (const side of [-1, 1])
    stamp('box', navy, finish + side * course.halfWidth, 3, course.length, .8, 6, .8)
  for (let i = -course.halfWidth; i < course.halfWidth; i++)
    for (let j = 0; j < 2; j++)
      stamp('box', (i + j) % 2 ? navy : snow, finish + i + .5, 5.5 + j, course.length, 1, 1, .8)

  for (const [shape, batch] of batches) {
    const material = shape === 'pine' || shape === 'rock'
      ? new T.MeshBasicMaterial({ map: textures![shape], alphaTest: .5 })
      : shape === 'ice' ? new T.MeshBasicMaterial({ map: textures!.ice })
      : new T.MeshLambertMaterial({
        fog: shape !== 'peak', depthWrite: shape !== 'peak', flatShading: true,
      })
    const mesh = new T.InstancedMesh(shapes[shape], material, batch.length)
    batch.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, color)
    })
    // The decorative skyline must sit behind even the most distant racers.
    if (shape === 'peak') mesh.renderOrder = -1
    const parent = shape === 'peak' ? horizon : slope
    parent.add(mesh)
  }
  for (const key of Object.keys(shapes) as Shape[]) if (!batches.has(key)) shapes[key].dispose()
  return { slope, highlight, horizon }
}
