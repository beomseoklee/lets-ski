import * as T from 'three'
import type { RaceTextures } from './art'
import { CONTACT, EFFECTS, MOUNTAIN as m, TERRAIN, VIEW } from './config'
import { createRng } from './rng'
import type { Course, RacerState } from './types'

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
  const hips = new T.Group()
  hips.name = 'hips'
  const figure = new T.Group()
  root.add(hips)
  hips.add(figure)
  hips.position.y = .78
  figure.position.y = -.78
  body.name = 'torso'
  figure.add(body)
  body.position.y = .78
  const materials: T.MeshStandardMaterial[] = []
  const limbs: { side: number, arm: T.Group, ski: T.Group, shin: T.Mesh, thigh: T.Mesh }[] = []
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
    const ski = new T.Group()
    ski.position.x = x
    figure.add(ski)
    part(ski, kit.ski, 0, .04, 0, .13, .06, 1.97)
    part(ski, suit, 0, .08, -.96, .13, .06, .26).rotation.x = .35
    part(ski, kit.accent, 0, .08, .75, .13, .03, .45)
    part(ski, kit.boot, 0, .18, 0, .18, .24, .36)
    const shin = part(figure, kit.shin, x, .39, -.08, .19, .42, .21)
    const thigh = part(figure, kit.trim, x * .8, .68, -.04, .22, .44, .24)
    const arm = new T.Group()
    arm.position.set(side * .26, .58, 0)
    body.add(arm)
    limbs.push({ side, shin, thigh, ski, arm })
    part(arm, suit, side * .07, -.23, -.03, .17, .51, .19).rotation.z = side * .32
    part(arm, kit.trim, side * .16, -.46, -.1, .17, .2, .22, true)
    part(arm, navy, side * .16, -.78, .49, .035, 1.45, .035).rotation.x = -1.05
    part(arm, suit, side * .16, -1.08, 1, .14, .04, .14).rotation.x = -1.05
  }
  part(body, suit, 0, .31, 0, .53, .7, .39)
  part(body, snow, 0, .46, 0, .55, .115, .4)
  part(body, navy, 0, .7, 0, .34, .18, .34)
  part(body, kit.helmet, 0, .92, -.07, .45, .47, .49, true)
  part(body, kit.band, 0, .91, -.1, .46, .105, .5)
  part(body, 0x3ee1ff, 0, .91, -.32, .38, .13, .1)
  const shadow = new T.Mesh(new T.CircleGeometry(1, 16),
    new T.MeshBasicMaterial({ color: navy, fog: false, transparent: true, opacity: .22, depthWrite: false }))
  shadow.scale.set(.58, 1.13, 1)

  function crouch(height: number) {
    body.position.y = height
    const bend = .78 - height
    for (const { shin, thigh } of limbs) {
      shin.rotation.x = -.42 - bend
      thigh.rotation.x = .55 + bend * 2
      thigh.position.y = .68 - bend * .65
    }
  }
  crouch(.78)
  function pose(fall: RacerState['fall'], wobble: number, reduced: boolean) {
    const { smoothstep, lerp } = T.MathUtils
    const roll = fall ? smoothstep(fall.time, 0, CONTACT.tumble) : 0
    const rise = fall ? smoothstep(fall.time, fall.duration - CONTACT.rise, fall.duration) : 0
    const down = roll * (1 - rise)
    const kick = reduced ? 0 : Math.sin(roll * Math.PI)
    const flail = kick * Math.sin(roll * VIEW.flail * CONTACT.tumble)
    const push = Math.sin(rise * Math.PI)
    // Pitch around the hips. Keep the skis clear as the boots go overhead.
    hips.rotation.x = -Math.PI * (.5 * down + (reduced ? 0 : 2 * roll))
    hips.rotation.z = kick * VIEW.twist
    hips.position.y = lerp(.78, VIEW.prone, down) + kick * VIEW.tumbleLift
    body.rotation.x = body.rotation.x * (1 - down) + push * .35
    body.rotation.z *= 1 - down
    for (const { arm, side, ski, shin } of limbs) {
      arm.rotation.z = side * (down * 1.1 + kick - push * .45) + flail + wobble
      arm.rotation.x = side * (flail + wobble) + down * .55 + push
      shin.rotation.x += side * flail * .4
      ski.rotation.x = down * Math.PI / 2 + side * flail * VIEW.twist
      ski.rotation.y = side * down * VIEW.splay
    }
  }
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
  return { root, body, shadow, crouch, pose, setOverlap }
}

const valley = EFFECTS.valley
// GUESS cool skylight in shade, neutral illumination on the sunward faces.
const palettes = {
  beginner: { fog: 0xd8efff, sky: 0xbadfff, sun: 0xfffaf3 },
  intermediate: { fog: 0xe2eff9, sky: 0xc1e5ff, sun: 0xfffcf8 },
  advanced: { fog: 0xe3e5f1, sky: 0xbad9ff, sun: 0xfff2e9 },
  expert: { fog: 0xd3e2ef, sky: 0xc8e4ff, sun: 0xf5fbff },
  master: { fog: 0xc6dcf6, sky: 0xa4cdff, sun: 0xebf6ff },
}

function skyline(map: T.Texture) {
  const radius = VIEW.skyDistance
  const height = radius * VIEW.skyHeight
  // Keep the lower painted slopes in proportion down to the distant crests.
  const geometry = grid(97, 4, (i, j) => {
    const angle = Math.PI * (i / 96 - .5)
    const v = [valley.crop, .14, VIEW.treeLine, 2][j]!
    const y = j < 2 ? -radius * (j ? .37 : 1) : height * (v - VIEW.treeLine)
    const u = .5 + angle * radius / (height * 2048 / 683)
    return [radius * Math.sin(angle), y, -radius * Math.cos(angle), u, v]
  })
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
    map, fog: false, depthWrite: false, side: T.DoubleSide,
  }))
  mesh.name = 'skyline'
  mesh.renderOrder = -2
  return mesh
}

function grid(columns: number, rows: number, vertex: (i: number, j: number) => number[]) {
  const points: number[] = [], uv: number[] = [], colors: number[] = [], indices: number[] = []
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const data = vertex(i, j)
      points.push(data[0]!, data[1]!, data[2]!)
      uv.push(data[3]!, data[4]!)
      if (data.length > 5) colors.push(data[5]!, data[6]!, data[7]!)
      const k = j * columns + i
      if (i && j) indices.push(k - columns - 1, k - columns, k - 1, k - 1, k - columns, k)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  if (colors.length) geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function piste(parent: T.Group, course: Course, map: T.Texture | null, floor: number) {
  const edge = course.halfWidth
  const sides = [edge + 3, edge + 8, edge + 14, edge + 22, 55, 85, m.width, 160, m.ridge, valley.flank]
  const bands = [...sides.map(x => -x).reverse(), ...Array.from({ length: 4 * edge + 1 }, (_, i) => i / 2 - edge), ...sides]
  const material = new T.MeshLambertMaterial({ map, vertexColors: true })
  material.defines = { USE_UV: true, PISTE_EDGE: edge.toFixed(1), SNOW_TILE: m.snowTile.toFixed(1),
    RIBS: (m.snowTile / m.corduroy).toFixed(2) }
  // Fade the fine comb marks before they alias. The wider groomer passes carry on into the distance.
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float rib = vUv.x * RIBS;
      float detail = 1.0 - smoothstep(0.15, 0.5, fwidth(rib));
      float groomed = 1.0 - smoothstep(PISTE_EDGE - 1.0, PISTE_EDGE, abs(vUv.x) * SNOW_TILE);
      diffuseColor.rgb *= 1.0 - vec3(0.085, 0.065, 0.04) * groomed * detail * (1.0 + cos(rib * 6.283185));
    `)
  }
  const trees = course.obstacles.filter(o => o.kind === 'tree')
  const end = course.length + m.beyond
  for (let start = -32; start < end; start += m.chunk) {
    const patches = course.features.filter(p => p.height && Math.abs(p.s - start - m.chunk / 2) < (m.chunk + p.length) / 2)
    const shadows = trees.filter(t => {
      const width = t.radius * TERRAIN.crown * 1.6 + m.shadowSoftness
      return t.s >= start - width && t.s <= start + m.chunk + t.height * m.shadowReach * m.shadowSkew + width
    })
    const geometry = grid(bands.length, Math.min(m.chunk, end - start) + 1, (i, j) => {
      const s = start + j, offset = bands[i]!, x = course.center(s) + offset
      const outside = Math.abs(offset) > edge
      const flank = T.MathUtils.smoothstep(Math.abs(offset), m.width, valley.flank)
      const runout = T.MathUtils.smoothstep(s, course.length + valley.apron, end)
      const lip = course.height(s, flank ? course.center(s) + Math.sign(offset) * m.width : x)
      const y = T.MathUtils.lerp(lip, floor - 1, Math.max(flank, runout))
      const p = patches.find(p => Math.abs(x - p.x) < p.width / 2 && Math.abs(s - p.s) < p.length / 2)
      // Bake tapered blue shadows into the snow, including over bumps and banks.
      let shade = 0
      for (const tree of shadows) {
        const travel = x - tree.x
        const u = travel / (tree.height * m.shadowReach)
        if (u < 0 || u > 1) continue
        const gap = Math.abs(s - tree.s + travel * m.shadowSkew)
        const width = tree.radius * TERRAIN.crown * (1.6 - u)
        shade = Math.max(shade, (1 - T.MathUtils.smoothstep(gap, 0, width + m.shadowSoftness)) * (1 - u * u))
      }
      const light = outside || offset % m.grooming === 0 ? .86 : 1
      return [x, y, -s, offset / m.snowTile, s / m.snowTile,
        light * (1.06 - .49 * shade - (p ? .18 : 0)),
        light * (1.08 - .34 * shade - (p ? .13 : 0)), light * (1.12 - .16 * shade)]
    })
    const mesh = new T.Mesh(geometry, material)
    mesh.name = 'piste'
    mesh.userData.start = start
    parent.add(mesh)
  }
}

// Conform markings to the same surface as the skis, including across a crest.
function patch(course: Course, x: number, s: number, width: number, length: number, material: T.Material) {
  const cols = Math.ceil(width), rows = Math.ceil(length)
  const mesh = new T.Mesh(grid(cols + 1, rows + 1, (i, j) => {
    const a = x + width * (i / cols - .5), b = s + length * (j / rows - .5)
    return [a, course.height(b, a) + .025, -b, i / cols, j / rows]
  }), material)
  return mesh
}

export function landscape(scene: T.Scene, course: Course, textures?: RaceTextures) {
  const random = createRng(course.length)
  const palette = palettes[course.skierClass]
  scene.background = new T.Color(textures?.backdrop ? palette.fog : 0xb4ddf9)
  scene.fog = new T.FogExp2(palette.fog, m.fog * valley.haze)
  const sun = new T.DirectionalLight(palette.sun, m.sun)
  sun.position.set(-60, 43, -32)
  scene.add(sun, new T.HemisphereLight(palette.sky, 0x80b5ff, m.sky))
  const slope = new T.Group()
  scene.add(slope)
  const finish = course.center(course.length)
  const floor = course.height(course.length, finish) - m.valleyDepth
  piste(slope, course, textures?.snow ?? null, floor)
  const distant = new T.Group()
  slope.add(distant)
  const basin = new T.Mesh(new T.PlaneGeometry(VIEW.far * 2, VIEW.far * 2),
    new T.MeshBasicMaterial({ color: 0x739db7, fog: false, depthWrite: false }))
  basin.name = 'valley'
  basin.rotation.x = -Math.PI / 2
  basin.position.set(0, floor, -course.length / 2)
  basin.renderOrder = -1
  distant.add(basin)
  const color = new T.Color()
  const tints = Array.from({ length: 60 * 14 }, () =>
    new T.Color(random() < .34 ? 0x275970 : 0xb4cede).multiplyScalar(.65 + random() * .35))
  // Duplicate corners so fields meet at sharp borders.
  const fields = grid(120, 28, (i, j) => {
    const col = Math.floor(i / 2), row = Math.floor(j / 2)
    const x = (col - 30 + i % 2 + (row + j % 2) * .23) * valley.field
    const s = course.length + m.beyond + (row + j % 2) * valley.field + x * .09
    const tint = tints[row * 60 + col]!
    return [x, floor, -s, 0, 0, tint.r, tint.g, tint.b]
  })
  const plots = new T.Mesh(fields, new T.MeshBasicMaterial({ vertexColors: true, fog: false }))
  plots.name = 'fields'
  distant.add(plots)
  const channel = (x: number) => course.length + valley.river +
    valley.meander * Math.sin(x / valley.bendScale) + valley.ripple * Math.sin(x / valley.rippleScale)
  const width = (x: number) => valley.bank + valley.lake * Math.exp(-((x / valley.lakeSpan) ** 2))
  const river = grid(161, 5, (i, j) => {
    const x = (i - 80) * 25
    const s = channel(x)
    color.setHex(j === 2 ? 0x187abb : j % 2 ? 0x41b9da : 0xc2f1ff)
    return [x, floor + 1, -s - width(x) * (j / 2 - 1), 0, 0, color.r, color.g, color.b]
  })
  const water = new T.Mesh(river, new T.MeshBasicMaterial({
    vertexColors: true, fog: false, polygonOffset: true, polygonOffsetUnits: -2,
  }))
  water.name = 'river'
  distant.add(water)

  const shade = new T.CircleGeometry(1, 16)
  const fade = new T.BufferAttribute(new Float32Array(shade.getAttribute('position').count * 4), 4)
  for (let i = 0; i < fade.count; i++) fade.setXYZW(i, 1, 1, 1, i ? 0 : 1)
  shade.setAttribute('color', fade)
  const shapes = {
    shade, wood: new T.CylinderGeometry(1, 1, 1, 10), end: new T.IcosahedronGeometry(1, 1),
    pine: new T.PlaneGeometry(), rock: new T.PlaneGeometry(), forest: new T.ConeGeometry(1, 1, 5),
    woods: new T.ConeGeometry(1, 1, 3, 1, true), box: new T.BoxGeometry(), cone: new T.ConeGeometry(1, 1, 7),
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
    if (textures?.backdrop) continue
    stamp('peak', 0x96b7d9, i * 24, height / 2 - m.peakBase, distance, 54, height, 34)
    stamp('peak', snow, i * 24, height * .85 - m.peakBase, distance, 16.5, height * .3, 10.5)
  }
  const haze = new T.Color(0xb3d2fc)
  valley.ranges.forEach((range, layer) => {
    const step = range / 48
    const flank = Math.ceil((course.length + 100) / step)
    const columns = 2 * flank + 193
    const groves: number[] = []
    const mist = valley.mist + layer * valley.mistStep
    const height = valley.relief[layer]!
    const geometry = grid(columns, 7, (i, j) => {
      // Long transverse spurs, returning up each side outside the valley.
      const u = (i - flank) / 48 - 2
      const fold = Math.sin(i * .14 + layer * 4) + .5 * Math.sin(i * .39 + layer)
      const radius = range * (.84 + .052 * j + .065 * fold + .022 * random())
      const x = radius * T.MathUtils.clamp(u, -1, 1)
      const s = course.length + radius - range * Math.max(0, Math.abs(u) - 1)
      const crest = 1 - Math.abs(j - 3) / 3
      const relief = height * (.66 + .2 * fold + .13 * random())
      const y = floor - 2 + crest * relief
      const forest = j > 0 && j <= 3 && Math.sin(i * .37 + j * .6 + layer) + random() > .4
      color.setHex(forest ? 0x103952 : 0x4776a2)
        .multiplyScalar(.56 + .7 * random()).lerp(haze, mist + .16 * (1 - crest))
      if (forest && i) groves.push(j * columns + i)
      return [x, y, -s, 0, 0, color.r, color.g, color.b]
    })
    // Anchor each grove to its triangle, including on the steep valley walls.
    const vertices = geometry.getAttribute('position')
    const tree = new T.Vector3(), along = new T.Vector3(), down = new T.Vector3()
    for (const i of groves) {
      color.fromBufferAttribute(geometry.getAttribute('color'), i)
      along.fromBufferAttribute(vertices, i - 1)
      down.fromBufferAttribute(vertices, i - columns)
      for (let k = 0; k < 3; k++) {
        const h = (9 + random() * 10) * (1 + layer * .18)
        tree.fromBufferAttribute(vertices, i).lerp(along, random() * .65).lerp(down, random() * .45)
        stamp('woods', color.getHex(), tree.x, tree.y + h * .43, -tree.z, h / 6, h, h / 6)
      }
    }
    const ridge = new T.Mesh(geometry, new T.MeshBasicMaterial({ vertexColors: true, fog: false, side: T.DoubleSide }))
    ridge.name = 'foothills'
    distant.add(ridge)
  })
  for (let i = 0; i < 550; i++) {
    const x = (random() - .5) * 1900
    const s = channel(x) + (random() < .5 ? -1 : 1) * (width(x) + 6 + random() * 49)
    const h = 5 + random() * 11
    stamp('woods', 0x164761, x, floor + h / 2, s, h / 4, h, h / 4)
  }
  function crown(shape: 'forest' | 'cone', x: number, y: number, s: number, r: number, lower: number, upper: number) {
    stamp(shape, lower, x, y + 2 * r, s, r, 2.6 * r, r)
    stamp(shape, upper, x, y + 3 * r, s, .8 * r, 2.4 * r, .8 * r)
    stamp(shape, snow, x, y + 3.5 * r, s, .62 * r, 1.85 * r, .62 * r)
  }
  const fir = new T.Color(0x307c70), snowColor = new T.Color(snow)
  const edge = course.halfWidth + TERRAIN.forestGap + TERRAIN.forestDepth + TERRAIN.clearing + valley.forestBuffer
  for (const side of [-1, 1]) {
    for (let s = 0; s < course.length + valley.apron; s += valley.forestSpacing) {
      const offset = T.MathUtils.lerp(edge, m.width, Math.sqrt(random()))
      const x = course.center(s) + side * offset
      const h = T.MathUtils.lerp(valley.minPine, valley.maxPine, random())
      // The crown spans .7 to 4.425 radii above the trunk base.
      const r = h / 3.725
      const tint = random()
      const lower = color.setHex(0x155061).lerp(fir, tint).getHex()
      const upper = color.lerp(snowColor, valley.frost).getHex()
      crown('forest', x, course.height(s, x) - .7 * r, s, r, lower, upper)
    }
  }
  const upright = new T.Matrix4()
  function picture(kind: 'pine' | 'rock', x: number, s: number, r: number) {
    const pixels = kind === 'pine' ? 768 : 512
    // Pine foliage spans about 3/4 of its canvas. Rocks fill nearly all of it.
    const width = 2 * r / (kind === 'pine' ? .75 : .95)
    const height = width * pixels / 512
    upright.setPosition(x, course.height(s, x), -s)
    stamp(kind, 0xffffff, 0, height * (.5 - 12 / pixels), 0, width, height, 1).premultiply(upright)
  }
  function pine(x: number, s: number, r: number) {
    if (textures?.pine) return picture('pine', x, s, r)
    const y = course.height(s, x)
    const trunk = r / TERRAIN.crown
    stamp('wood', 0x493127, x, y + r, s, trunk, 2 * r, trunk)
    crown('cone', x, y, s, r, 0x155061, 0x26736d)
  }
  for (const side of [-1, 1]) {
    for (let s = -m.markerSpacing; s < course.length + valley.apron; s += m.markerSpacing) {
      const x = course.center(s) + side * course.halfWidth
      const y = course.height(s, x)
      const h = m.markerHeight, w = m.markerWidth
      stamp('box', navy, x, y + h * .35, s, w, h * .7, w)
      stamp('box', 0xff5618, x, y + h * .85, s, w * 1.7, h * .3, w * 1.7)
    }
  }
  const vertical = new T.Vector3(0, 1, 0)
  for (const { kind, s, x, radius: r, axis, height } of course.obstacles) {
    const { y, ds, dx } = course.surface(s, x)
    const spread = kind === 'tree' ? TERRAIN.crown * r : 2 * r
    const along = new T.Vector3(axis?.x ?? 1, 0, -(axis?.s ?? 0))
    along.y = along.x * dx - along.z * ds
    const normal = new T.Vector3(-dx, 1, ds).normalize()
    const width = axis ? along.length() + spread : spread
    along.normalize()
    const plane = new T.Matrix4().makeBasis(along, normal.clone().cross(along), normal).setPosition(x, y + .045, -s)
    stamp('shade', navy, 0, 0, 0, width, spread, 1).premultiply(plane)
    if (kind === 'tree') pine(x, s, r * TERRAIN.crown)
    else if (kind === 'rock') {
      if (textures?.rock) picture('rock', x, s, r)
      else stamp('stone', 0x404c65, x, y + .65 * r, s, r, 1.35 * r, r)
    } else if (axis) {
      const end = (side: number) => {
        const a = s + side * axis.s, b = x + side * axis.x
        const h = course.height(a, b) + r
        stamp('end', 0xb77438, b, h, a, r, r, r)
        return new T.Vector3(b, h, -a)
      }
      const a = end(-1), b = end(1)
      const direction = b.clone().sub(a)
      const rotation = new T.Quaternion().setFromUnitVectors(vertical, direction.clone().normalize())
      const pose = new T.Matrix4().makeRotationFromQuaternion(rotation).setPosition(a.lerp(b, .5))
      stamp('wood', 0x542716, 0, 0, 0, r, direction.length(), r).premultiply(pose)
    } else {
      stamp('wood', 0x522719, x, y + (height - r) / 2, s, r, height + r, r)
      stamp('wood', 0xda9650, x, y + height, s, .9 * r, .03, .9 * r)
    }
  }
  for (const p of course.features) {
    if (p.kind !== 'drop') continue
    const lip = patch(course, p.x, p.s - p.length / 2, p.width, m.lipStripe, new T.MeshBasicMaterial({ color: 0x1676bb }))
    lip.name = 'drop'
    slope.add(lip)
  }
  const ice = new T.MeshBasicMaterial({ color: 0x80daff, map: textures?.ice ?? null, polygonOffset: true, polygonOffsetFactor: -1 })
  for (const p of course.ice) {
    const mesh = patch(course, p.x, p.s, p.width, p.length, ice)
    mesh.name = 'ice'
    slope.add(mesh)
  }
  course.gates.forEach(({ x, s, width }, i) => {
    const color = i % 2 ? 0x0757ed : 0xed180e
    for (const side of [-1, 1]) {
      const pole = x + side * width / 2
      const y = course.height(s, pole)
      stamp('box', color, pole, y + 1.5, s, .15, 3, .15)
      stamp('box', color, pole + side * .6, y + 2.42, s, 1.2, 1, .12)
      stamp('box', snow, pole + side * .6, y + 2.23, s, 1.21, .16, .13)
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
  const line = new T.Mesh(new T.BoxGeometry(1, .04, .3), new T.MeshBasicMaterial({ color: gold }))
  slope.add(line)
  function markGate(index: number) {
    const gate = course.gates[index]
    highlight.visible = line.visible = !!gate
    if (!gate) return
    const { x, s, width } = gate
    const { y, dx, ds } = course.surface(s, x)
    highlight.position.set(x, y, -s)
    for (const arrow of highlight.children) arrow.position.y = 4.1 + dx * arrow.position.x
    line.position.set(x, y + .04, -s)
    line.scale.x = width * Math.hypot(1, dx)
    line.rotation.set(Math.atan(ds), 0, Math.atan(dx), 'ZXY')
  }
  markGate(0)
  const lines = new T.MeshBasicMaterial({ color: navy })
  for (const s of [0, course.length])
    slope.add(patch(course, course.center(s), s, course.halfWidth * 2, .42, lines))
  const finishY = course.height(course.length, finish)
  for (const side of [-1, 1])
    stamp('box', navy, finish + side * course.halfWidth, finishY + 3, course.length, .8, 6, .8)
  for (let i = -course.halfWidth; i < course.halfWidth; i++)
    for (let j = 0; j < 2; j++)
      stamp('box', (i + j) % 2 ? navy : snow, finish + i + .5, finishY + 5.5 + j, course.length, 1, 1, .8)

  const ranges: { mesh: T.InstancedMesh, stations: number[] }[] = []
  for (const [shape, batch] of batches) {
    const material = shape === 'shade'
      ? new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .45, depthWrite: false })
      : shape === 'woods' ? new T.MeshBasicMaterial({ fog: false })
      : shape === 'pine' || shape === 'rock'
        ? new T.MeshBasicMaterial({ map: textures![shape], alphaTest: .5 })
        : new T.MeshLambertMaterial({ fog: shape !== 'peak', depthWrite: shape !== 'peak', flatShading: true })
    const mesh = new T.InstancedMesh(shapes[shape], material, batch.length)
    mesh.name = shape
    if (shape !== 'peak' && shape !== 'woods') {
      batch.sort((a, b) => b.matrix.elements[14] - a.matrix.elements[14])
      ranges.push({ mesh, stations: batch.map(item => -item.matrix.elements[14]) })
    }
    batch.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, color)
    })
    mesh.computeBoundingSphere()
    // The decorative skyline must sit behind even the most distant racers.
    if (shape === 'peak') mesh.renderOrder = -1
    const parent = shape === 'peak' ? horizon : shape === 'woods' ? distant : slope
    parent.add(mesh)
  }
  for (const key of Object.keys(shapes) as Shape[]) if (!batches.has(key)) shapes[key].dispose()
  function drawDistance(s: number) {
    for (const { mesh, stations } of ranges) {
      while (mesh.count && stations[mesh.count - 1]! > s + m.draw) mesh.count--
      while (mesh.count < stations.length && stations[mesh.count]! <= s + m.draw) mesh.count++
    }
    for (const child of slope.children) {
      if (child.name === 'piste') child.visible = child.userData.start < s + m.draw
    }
  }
  return { slope, markGate, horizon, drawDistance }
}
