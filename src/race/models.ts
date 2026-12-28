import * as T from 'three'
import type { RaceTextures } from './art'
import { MOUNTAIN as m, TERRAIN, VIEW } from './config'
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
  const legs: { shin: T.Mesh, thigh: T.Mesh }[] = []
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
    const shin = part(root, kit.shin, x, .39, -.08, .19, .42, .21)
    const thigh = part(root, kit.trim, x * .8, .68, -.04, .22, .44, .24)
    legs.push({ shin, thigh })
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
  shadow.scale.set(.58, 1.13, 1)

  function crouch(height: number) {
    body.position.y = height
    const bend = .78 - height
    for (const { shin, thigh } of legs) {
      shin.rotation.x = -.42 - bend
      thigh.rotation.x = .55 + bend * 2
      thigh.position.y = .68 - bend * .65
    }
  }
  crouch(.78)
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
  return { root, body, shadow, crouch, setOverlap }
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
  // The tree line straddles the horizon. Fade the bottom row into the valley haze.
  const distance = VIEW.skyDistance
  const height = distance * VIEW.skyHeight
  const width = distance * 12
  const geometry = new T.PlaneGeometry(width, height * 2, 1, 2)
  const uv = geometry.getAttribute('uv')
  const points = geometry.getAttribute('position')
  const colors = []
  for (let i = 0; i < uv.count; i++) {
    const v = uv.getY(i)
    uv.setXY(i, .5 + (uv.getX(i) - .5) * width / (height * 2048 / 683), v === .5 ? .05 : v * 4)
    points.setY(i, height * (uv.getY(i) - 1))
    colors.push(1, 1, 1, v ? 1 : 0)
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
    map, vertexColors: true, transparent: true, fog: false, depthWrite: false,
  }))
  mesh.position.set(0, height - distance * VIEW.treeLine, -distance)
  mesh.renderOrder = -1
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
  const sides = [edge + 3, edge + 8, edge + 14, edge + 22, 55, 85, m.width, m.ridge]
  const bands = [...sides.map(x => -x).reverse(), ...Array.from({ length: 4 * edge + 1 }, (_, i) => i / 2 - edge), ...sides]
  const material = new T.MeshLambertMaterial({ map, vertexColors: true, flatShading: true })
  const end = course.length + m.beyond
  for (let start = -32; start < end; start += m.chunk) {
    const patches = course.features.filter(p => p.height && Math.abs(p.s - start - m.chunk / 2) < (m.chunk + p.length) / 2)
    const geometry = grid(bands.length, Math.min(m.chunk, end - start) + 1, (i, j) => {
      const s = start + j, offset = bands[i]!, x = course.center(s) + offset
      const outside = Math.abs(offset) > edge
      const y = Math.abs(offset) > m.width || s === end ? floor : course.height(s, x)
      const p = patches.find(p => Math.abs(x - p.x) < p.width / 2 && Math.abs(s - p.s) < p.length / 2)
      if (p?.kind === 'ramp' && Math.abs(s - p.s - p.length / 4) < .6)
        return [x, y, -s, x / m.snowTile, s / m.snowTile, .05, .33, .72]
      const light = outside ? .8 : p ? .76 : s % m.grooming ? 1 : .935
      return [x, y, -s, x / m.snowTile, s / m.snowTile, light, light, outside || p ? 1 : light]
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
  const palette = palettes[textures?.backdrop ? course.skierClass : 'beginner']
  scene.background = new T.Color(textures?.backdrop ? palette.fog : 0xb4ddf9)
  scene.fog = new T.FogExp2(palette.fog, m.fog)
  const sun = new T.DirectionalLight(palette.sun, m.sun)
  sun.position.set(-70, 29, -14)
  scene.add(sun, new T.HemisphereLight(0xffffff, 0x9fbada, m.sky))
  const slope = new T.Group()
  scene.add(slope)
  const finish = course.center(course.length)
  const floor = course.height(course.length, finish) - m.valleyDepth
  piste(slope, course, textures?.snow ?? null, floor)
  const valley = new T.Mesh(new T.PlaneGeometry(VIEW.far, VIEW.far), new T.MeshLambertMaterial({ color: 0xabc9df }))
  valley.name = 'valley'
  valley.rotation.x = -Math.PI / 2
  valley.position.set(0, floor, -course.length / 2)
  slope.add(valley)

  const shade = new T.CircleGeometry(1, 16)
  const fade = new T.BufferAttribute(new Float32Array(shade.getAttribute('position').count * 4), 4)
  for (let i = 0; i < fade.count; i++) fade.setXYZW(i, 1, 1, 1, i ? 0 : 1)
  shade.setAttribute('color', fade)
  const shapes = {
    shade, wood: new T.CylinderGeometry(1, 1, 1, 10), end: new T.IcosahedronGeometry(1, 1),
    pine: new T.PlaneGeometry(), rock: new T.PlaneGeometry(), forest: new T.ConeGeometry(1, 1, 5),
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
    if (textures?.backdrop) continue
    stamp('peak', 0x96b7d9, i * 24, height / 2 - 12, distance, 54, height, 34)
    stamp('peak', snow, i * 24, height * .85 - 12, distance, 16.5, height * .3, 10.5)
  }
  for (const side of [-1, 1]) {
    const ridge = grid(5, Math.ceil((course.length + 600) / 30), (i, j) => {
      const s = j * 30 - 60, k = side > 0 ? i : 4 - i
      const x = side * (m.ridge + (k - 2) * 48)
      const base = course.height(Math.min(course.length, s), course.center(Math.min(course.length, s)))
      const y = Math.max(floor + 8, base - m.ridgeDrop + 28 * Math.sin(s / 75 + side) + random() * 23)
      if (k === 2 && random() < .65)
        for (let n = 0; n < 12; n++)
          stamp('forest', 0x164d53, x + random() * 18 - 9, y, s + random() * 10 - 5, 4, 18 + random() * 15, 4)
      return [x, k === 0 || k === 4 ? floor : y - Math.abs(k - 2) * 22, -s, 0, 0]
    })
    slope.add(new T.Mesh(ridge, new T.MeshLambertMaterial({ color: 0x7599b2, flatShading: true })))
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
    upright.setPosition(x, course.height(s, x), -s)
    const trunk = r / TERRAIN.crown
    stamp('wood', 0x493127, 0, r, 0, trunk, 2 * r, trunk).premultiply(upright)
    stamp('cone', 0x155061, 0, 2 * r, 0, r, 2.6 * r, r).premultiply(upright)
    stamp('cone', 0x26736d, 0, 3 * r, 0, .8 * r, 2.4 * r, .8 * r).premultiply(upright)
    stamp('cone', snow, 0, 3.5 * r, 0, .62 * r, 1.85 * r, .62 * r).premultiply(upright)
  }
  for (const side of [-1, 1]) {
    for (let s = -12; s < course.length + 150; s += m.markerSpacing) {
      const x = course.center(s) + side * course.halfWidth
      const y = course.height(s, x)
      stamp('box', navy, x, y + .58, s, .11, 1.16, .11)
      stamp('box', 0xff5626, x, y + 1.15, s, .19, .42, .19)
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
      : shape === 'pine' || shape === 'rock'
        ? new T.MeshBasicMaterial({ map: textures![shape], alphaTest: .5 })
        : new T.MeshLambertMaterial({ fog: shape !== 'peak', depthWrite: shape !== 'peak', flatShading: true })
    const mesh = new T.InstancedMesh(shapes[shape], material, batch.length)
    mesh.name = shape
    if (shape !== 'peak') {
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
    const parent = shape === 'peak' ? horizon : slope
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
